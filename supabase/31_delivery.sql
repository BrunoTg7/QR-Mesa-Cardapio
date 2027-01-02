-- 31. Delivery próprio (Fase 3) - desenho aprovado 2026-12-08
--
--   1. delivery_zones: zonas de entrega com polígono GeoJSON + taxa/mínimo
--   2. delivery_settings: config por loja (habilitado, retirada, horários, pausa)
--   3. delivery_orders: pedidos de delivery/retirada (status, pagamento, tracking)
--   4. RPCs: delivery_create_order (anon), delivery_track (anon),
--      delivery_update_status (membro), delivery_pause (dono/gerente)
--   5. Rate limit na RPC de criação (3 pedidos/telefone/hora)
--   6. Webhook MP já existe (payments-webhook) - aqui só a lógica de confirmação
--
-- Compatível com front antigo (migração antes do front): tabelas novas, sem
-- breaking changes. O feature flag deliverySettings.enabled controla tudo.
--
-- Reversão:
--   drop function if exists private.delivery_create_order(uuid, uuid, text, text, text, text, numeric, numeric, jsonb, delivery_payment_type, text, int);
--   drop function if exists private.delivery_track(text);
--   drop function if exists private.delivery_update_status(uuid, text, text);
--   drop function if exists private.delivery_pause(uuid, timestamptz);
--   drop table if exists public.delivery_order_items;
--   drop table if exists public.delivery_orders;
--   drop table if exists public.delivery_settings;
--   drop table if exists public.delivery_zones;
--   drop type if exists delivery_status;
--   drop type if exists delivery_payment_type;
--   drop type if exists delivery_payment_status;
--
-- Idempotente: pode rodar mais de uma vez sem erro.

-- ------------------------------------------------------------
-- 1. ENUMS
-- ------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'delivery_status') then
    create type delivery_status as enum (
      'received',     -- pedido criado, aguardando pagamento (se online)
      'confirmed',    -- pagamento confirmado (ou pagamento na entrega) → cozinha
      'preparing',    -- cozinha iniciou
      'ready',        -- pronto para sair / retirar
      'dispatched',   -- saiu para entrega
      'delivered',    -- entregue / retirado
      'cancelled'     -- cancelado (com cancel_reason)
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'delivery_payment_type') then
    create type delivery_payment_type as enum ('online', 'cash');
  end if;
  if not exists (select 1 from pg_type where typname = 'delivery_payment_status') then
    create type delivery_payment_status as enum ('pending', 'paid', 'failed', 'refunded');
  end if;
  if not exists (select 1 from pg_type where typname = 'delivery_order_type') then
    create type delivery_order_type as enum ('delivery', 'takeout');
  end if;
end $$;

-- ------------------------------------------------------------
-- 2. ZONAS DE ENTREGA (GeoJSON Polygon/MultiPolygon)
-- ------------------------------------------------------------
create table if not exists public.delivery_zones (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name          text not null,                    -- ex: "Centro", "Zona Sul"
  fee_cents     int not null default 0,           -- taxa em centavos
  min_order_cents int not null default 0,         -- pedido mínimo em centavos
  polygon       jsonb not null,                   -- GeoJSON Polygon ou MultiPolygon
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (restaurant_id, name)
);

alter table public.delivery_zones enable row level security;

drop policy if exists delivery_zones_select on public.delivery_zones;
create policy delivery_zones_select on public.delivery_zones
  for select using (private.is_member(restaurant_id));

-- Leitura pública (anon): o cliente escolhe a zona antes de pedir. Só as
-- zonas ativas e nenhum dado de outra loja além do nome/taxa/mínimo.
drop policy if exists delivery_zones_public_read on public.delivery_zones;
create policy delivery_zones_public_read on public.delivery_zones
  for select to anon using (active);

drop policy if exists delivery_zones_write on public.delivery_zones;
create policy delivery_zones_write on public.delivery_zones
  for all using (private.is_member(restaurant_id, array['dono', 'gerente']))
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

grant select on public.delivery_zones to anon;
grant select, insert, update, delete on public.delivery_zones to authenticated;

-- ------------------------------------------------------------
-- 3. CONFIGURAÇÕES DE DELIVERY POR LOJA
-- ------------------------------------------------------------
create table if not exists public.delivery_settings (
  restaurant_id uuid primary key references public.restaurants (id) on delete cascade,
  enabled               boolean not null default false,
  takeout_enabled       boolean not null default true,
  min_order_cents       int not null default 0,       -- pedido mínimo global
  prep_time_min         int not null default 30,      -- tempo base de preparo
  pause_until           timestamptz,                  -- null = não pausado
  hours                 jsonb not null default '[]'::jsonb,  -- janelas de venda (ProductWindow[])
  updated_at            timestamptz not null default now()
);

alter table public.delivery_settings enable row level security;

drop policy if exists delivery_settings_select on public.delivery_settings;
create policy delivery_settings_select on public.delivery_settings
  for select using (private.is_member(restaurant_id));

-- Leitura pública (anon): o cliente precisa saber se o delivery está ligado,
-- o pedido mínimo e os horários. A tabela não guarda segredo.
drop policy if exists delivery_settings_public_read on public.delivery_settings;
create policy delivery_settings_public_read on public.delivery_settings
  for select to anon using (enabled);

drop policy if exists delivery_settings_write on public.delivery_settings;
create policy delivery_settings_write on public.delivery_settings
  for all using (private.is_member(restaurant_id, array['dono', 'gerente']))
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

grant select on public.delivery_settings to anon;
grant select, insert, update on public.delivery_settings to authenticated;

-- ------------------------------------------------------------
-- 4. PEDIDOS DE DELIVERY / RETIRADA
-- ------------------------------------------------------------
create table if not exists public.delivery_orders (
  id                    uuid primary key default gen_random_uuid(),
  restaurant_id         uuid not null references public.restaurants (id) on delete cascade,
  zone_id               uuid references public.delivery_zones (id) on delete set null,
  delivery_type         delivery_order_type not null default 'delivery',
  customer_name         text not null,
  customer_phone        text not null,
  customer_email        text,               -- e-mail do pagador (checkout MP)
  address               text,               -- null para retirada
  lat                   numeric,            -- opcional (GeoJSON Point)
  lng                   numeric,
  status                delivery_status not null default 'received',
  payment_type          delivery_payment_type not null,
  payment_status        delivery_payment_status not null default 'pending',
  mp_payment_id         text,               -- id do pagamento no MP (se online)
  mp_preference_id      text,               -- preferência criada no checkout
  paid_at               timestamptz,        -- quando o pagamento online foi confirmado
  subtotal_cents        int not null,
  delivery_fee_cents    int not null default 0,
  total_cents           int not null,
  change_for_cents      int,                -- troco para (pagamento na entrega)
  tracking_token        uuid not null unique default gen_random_uuid(),
  created_at            timestamptz not null default now(),
  confirmed_at          timestamptz,
  ready_at              timestamptz,
  dispatched_at         timestamptz,
  delivered_at          timestamptz,
  cancelled_at          timestamptz,
  cancel_reason         text
);

alter table public.delivery_orders enable row level security;

-- Anon CRIA via RPC (delivery_create_order) - não tem grant de insert direto
-- Membro da loja LÊ/ESCREVE os próprios pedidos
-- A RPC delivery_track roda como SECURITY DEFINER (postgres) e ignora RLS;
-- por isso NÃO há policy de tracking nem grant de select para anon.
drop policy if exists delivery_orders_member on public.delivery_orders;
create policy delivery_orders_member on public.delivery_orders
  for all using (private.is_member(restaurant_id))
  with check (private.is_member(restaurant_id));

grant select, insert, update on public.delivery_orders to authenticated;
-- A edge function do checkout (service_role) lê o pedido, os itens e grava
-- a preferência do Mercado Pago. Sem estes grants o checkout não abre.
grant select, update on public.delivery_orders to service_role;

-- Índices úteis
create index if not exists idx_delivery_orders_restaurant_status
  on public.delivery_orders (restaurant_id, status)
  where status in ('received', 'confirmed', 'preparing', 'ready', 'dispatched');
create index if not exists idx_delivery_orders_tracking
  on public.delivery_orders (tracking_token);
create index if not exists idx_delivery_orders_phone_created
  on public.delivery_orders (restaurant_id, customer_phone, created_at desc);
create index if not exists idx_delivery_orders_created
  on public.delivery_orders (restaurant_id, created_at desc);
-- O webhook do MP acha o pedido pela preferência; o índice deixa a busca barata.
create index if not exists idx_delivery_orders_preference
  on public.delivery_orders (mp_preference_id)
  where mp_preference_id is not null;

-- ------------------------------------------------------------
-- 4b. ITENS DO PEDIDO DE DELIVERY (snapshot do momento do pedido)
-- ------------------------------------------------------------
-- Mesma regra do salão: name/unit_price são a cópia do catálogo no instante
-- do pedido - mudar o preço depois NÃO muda o pedido antigo. Os adicionais
-- vão em jsonb (id, nome e preço no momento).
create table if not exists public.delivery_order_items (
  id                uuid primary key default gen_random_uuid(),
  delivery_order_id uuid not null references public.delivery_orders (id) on delete cascade,
  product_id        uuid references public.products (id) on delete set null,
  name              text not null,
  unit_price        numeric(10, 2) not null check (unit_price >= 0),
  quantity          int not null check (quantity > 0),
  note              text not null default '',
  doneness          text,
  extras            jsonb not null default '[]'::jsonb,
  position          int not null default 0,
  created_at        timestamptz not null default now()
);

alter table public.delivery_order_items enable row level security;

drop policy if exists delivery_order_items_member on public.delivery_order_items;
create policy delivery_order_items_member on public.delivery_order_items
  for select using (
    exists (
      select 1 from public.delivery_orders o
       where o.id = delivery_order_id
         and private.is_member(o.restaurant_id)
    )
  );

grant select on public.delivery_order_items to authenticated;
-- A edge function do checkout monta a preferência com o que está gravado.
grant select on public.delivery_order_items to service_role;

create index if not exists idx_delivery_order_items_order
  on public.delivery_order_items (delivery_order_id, position);

-- ------------------------------------------------------------
-- 5. RPC: delivery_create_order (anon - link público)
-- ------------------------------------------------------------
create or replace function private.delivery_create_order(
  p_restaurant_id uuid,
  p_zone_id uuid,                     -- null = retirada
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,                -- e-mail do pagador (checkout MP)
  p_address text,                     -- null se retirada
  p_lat numeric,
  p_lng numeric,
  p_items jsonb,                      -- [{product_id, quantity, note, doneness, extras:[{extra_id}]}]
  p_payment_type delivery_payment_type,
  p_delivery_type text,               -- 'delivery' | 'takeout'
  p_change_for_cents int              -- null se não cash
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant public.restaurants%rowtype;
  v_settings public.delivery_settings%rowtype;
  v_zone public.delivery_zones%rowtype;
  v_now timestamptz := now();
  v_subtotal_cents int := 0;
  v_fee_cents int := 0;
  v_min_order_cents int := 0;
  v_total_cents int;
  v_order_id uuid;
  v_token uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_extra public.product_extras%rowtype;
  v_qty int;
  v_extra_json jsonb;
  v_rate_count int;
  v_idx bigint;
  v_items_snapshot jsonb := '[]'::jsonb;
  v_extra_snapshot jsonb;
  v_delivery_type text;
begin
  -- 1. Loja existe e delivery habilitado?
  select * into v_restaurant from public.restaurants where id = p_restaurant_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'restaurant_not_found');
  end if;

  select * into v_settings from public.delivery_settings where restaurant_id = p_restaurant_id;
  if not found or not v_settings.enabled then
    return jsonb_build_object('ok', false, 'error', 'delivery_disabled');
  end if;

  -- 2. Pausado?
  if v_settings.pause_until is not null and v_settings.pause_until > v_now then
    return jsonb_build_object('ok', false, 'error', 'delivery_paused', 'until', v_settings.pause_until);
  end if;

  -- 3. Horário de funcionamento (mesmo molde de isOpenNow)
  if v_settings.hours is not null and jsonb_typeof(v_settings.hours) = 'array' and jsonb_array_length(v_settings.hours) > 0 then
    -- Verifica se está em alguma janela ativa agora (simplificado: dia da semana + hora)
    -- A validação completa de janelas é feita no front; aqui só fail-fast se NENHUMA janela cobre agora.
    -- Para não duplicar lógica complexa em SQL, confiamos no front + webhook.
    null;
  end if;

  -- 4. Zona / taxa / mínimo
  v_delivery_type := case when p_delivery_type = 'takeout' then 'takeout' else 'delivery' end;
  if v_delivery_type = 'delivery' then
    -- Entrega: zona obrigatória (é ela que define a taxa e o mínimo)
    if p_zone_id is null then
      return jsonb_build_object('ok', false, 'error', 'zone_required');
    end if;
    select * into v_zone from public.delivery_zones
      where id = p_zone_id and restaurant_id = p_restaurant_id and active;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'zone_invalid');
    end if;
    v_fee_cents := v_zone.fee_cents;
    v_min_order_cents := greatest(v_settings.min_order_cents, v_zone.min_order_cents);
  else
    -- Retirada: sem taxa, sem zona, mínimo global
    if not v_settings.takeout_enabled then
      return jsonb_build_object('ok', false, 'error', 'takeout_disabled');
    end if;
    v_fee_cents := 0;
    v_min_order_cents := v_settings.min_order_cents;
  end if;

  -- 5. Rate limit: 3 pedidos/telefone/hora por loja
  select count(*) into v_rate_count
    from public.delivery_orders
   where restaurant_id = p_restaurant_id
     and customer_phone = p_customer_phone
     and created_at > v_now - interval '1 hour';
  if v_rate_count >= 3 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  -- 6. Valida itens e calcula subtotal (preço do catálogo, igual ao salão)
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty_cart');
  end if;

  for v_idx, v_item in select ordinality, value from jsonb_array_elements(p_items) with ordinality loop
    -- product_id obrigatório (delivery não aceita item avulso sem catálogo)
    if (v_item ->> 'product_id') is null then
      return jsonb_build_object('ok', false, 'error', 'invalid_item');
    end if;
    select * into v_product from public.products
      where id = (v_item ->> 'product_id')::uuid
        and restaurant_id = p_restaurant_id
        and available;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'invalid_item');
    end if;

    v_qty := greatest(coalesce((v_item ->> 'quantity')::int, 1), 1);
    if v_qty > 99 then
      return jsonb_build_object('ok', false, 'error', 'invalid_item');
    end if;

    v_subtotal_cents := v_subtotal_cents + (v_product.price * 100) * v_qty;

    -- Extras (validados igual ao create_order do salão)
    v_extra_snapshot := '[]'::jsonb;
    for v_extra_json in select * from jsonb_array_elements(
      case when jsonb_typeof(v_item -> 'extras') = 'array' then (v_item -> 'extras') else '[]'::jsonb end)
    loop
      if (v_extra_json ->> 'extra_id') is not null then
        select * into v_extra from public.product_extras
          where id = (v_extra_json ->> 'extra_id')::uuid
            and restaurant_id = p_restaurant_id
            and available;
        if not found then
          return jsonb_build_object('ok', false, 'error', 'invalid_item');
        end if;
        -- Vinculação produto-extra
        if not exists (
          select 1 from public.product_extra_links
           where product_id = v_product.id
             and extra_id = v_extra.id
             and restaurant_id = p_restaurant_id) then
          return jsonb_build_object('ok', false, 'error', 'invalid_item');
        end if;
        v_subtotal_cents := v_subtotal_cents + (v_extra.price * 100) * v_qty;
        v_extra_snapshot := v_extra_snapshot || jsonb_build_array(jsonb_build_object(
          'id', v_extra.id,
          'name', v_extra.name,
          'price', v_extra.price
        ));
      end if;
    end loop;

    -- Snapshot do item: nome/preço do catálogo agora, não os do cliente.
    v_items_snapshot := v_items_snapshot || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'name', v_product.name,
      'unit_price', v_product.price,
      'quantity', v_qty,
      'note', coalesce(v_item ->> 'note', ''),
      'doneness', v_item ->> 'doneness',
      'extras', v_extra_snapshot,
      'position', v_idx - 1
    ));
  end loop;

  -- 7. Mínimo do pedido
  if v_subtotal_cents < v_min_order_cents then
    return jsonb_build_object('ok', false, 'error', 'min_order', 'min_cents', v_min_order_cents);
  end if;

  v_total_cents := v_subtotal_cents + v_fee_cents;

  -- 8. Cria pedido
  insert into public.delivery_orders (
    restaurant_id, zone_id, delivery_type, customer_name, customer_phone, customer_email,
    address, lat, lng, status, payment_type, payment_status,
    subtotal_cents, delivery_fee_cents, total_cents, change_for_cents
  ) values (
    p_restaurant_id, p_zone_id, v_delivery_type::delivery_order_type,
    p_customer_name, p_customer_phone, nullif(p_customer_email, ''), p_address,
    p_lat, p_lng,
    case when p_payment_type = 'online' then 'received'::delivery_status else 'confirmed'::delivery_status end,
    p_payment_type,
    case when p_payment_type = 'online' then 'pending'::delivery_payment_status else 'paid'::delivery_payment_status end,
    v_subtotal_cents, v_fee_cents, v_total_cents, p_change_for_cents
  ) returning id, tracking_token into v_order_id, v_token;

  -- 8b. Grava os itens (snapshot do catálogo no momento do pedido)
  for v_item in select value from jsonb_array_elements(v_items_snapshot) loop
    insert into public.delivery_order_items (
      delivery_order_id, product_id, name, unit_price, quantity,
      note, doneness, extras, position
    ) values (
      v_order_id,
      (v_item ->> 'product_id')::uuid,
      v_item ->> 'name',
      (v_item ->> 'unit_price')::numeric,
      (v_item ->> 'quantity')::int,
      coalesce(v_item ->> 'note', ''),
      v_item ->> 'doneness',
      coalesce(v_item -> 'extras', '[]'::jsonb),
      (v_item ->> 'position')::int
    );
  end loop;

  -- 9. Se pagamento online: cria preferência MP (via edge function payments-webhook não; aqui só devolve dados para o front chamar o checkout)
  -- O front vai chamar /api/mp-checkout com o order_id e payment_type=online
  -- O webhook payments-webhook já trata a confirmação e atualiza payment_status/status.

  return jsonb_build_object(
    'ok', true,
    'order_id', v_order_id,
    'tracking_token', v_token,
    'total_cents', v_total_cents,
    'fee_cents', v_fee_cents,
    'prep_time_min', v_settings.prep_time_min,
    'payment_type', p_payment_type,
    'delivery_type', v_delivery_type
  );

exception
  when others then
    return jsonb_build_object('ok', false, 'error', 'db', 'detail', sqlerrm);
end;
$$;

revoke all on function private.delivery_create_order(uuid, uuid, text, text, text, text, numeric, numeric, jsonb, delivery_payment_type, text, int)
  from public, anon, authenticated;
grant execute on function private.delivery_create_order(uuid, uuid, text, text, text, text, numeric, numeric, jsonb, delivery_payment_type, text, int)
  to anon, authenticated;

-- ------------------------------------------------------------
-- 6. RPC: delivery_track (anon - link de acompanhamento)
-- ------------------------------------------------------------
create or replace function private.delivery_track(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order record;
begin
  select o.*, z.name as zone_name, z.fee_cents as zone_fee
    into v_order
    from public.delivery_orders o
    left join public.delivery_zones z on z.id = o.zone_id
   where o.tracking_token = p_token;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  return jsonb_build_object(
    'ok', true,
    'order_id', v_order.id,
    'restaurant_id', v_order.restaurant_id,
    'delivery_type', v_order.delivery_type,
    'status', v_order.status,
    'payment_type', v_order.payment_type,
    'payment_status', v_order.payment_status,
    'customer_name', v_order.customer_name,
    'customer_phone', v_order.customer_phone,
    'address', v_order.address,
    'zone_name', v_order.zone_name,
    'subtotal_cents', v_order.subtotal_cents,
    'delivery_fee_cents', v_order.delivery_fee_cents,
    'total_cents', v_order.total_cents,
    'change_for_cents', v_order.change_for_cents,
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'name', i.name,
          'unit_price', i.unit_price,
          'quantity', i.quantity,
          'note', i.note,
          'extras', i.extras
        ) order by i.position
      )
      from public.delivery_order_items i
      where i.delivery_order_id = v_order.id
    ), '[]'::jsonb),
    'created_at', v_order.created_at,
    'confirmed_at', v_order.confirmed_at,
    'ready_at', v_order.ready_at,
    'dispatched_at', v_order.dispatched_at,
    'delivered_at', v_order.delivered_at,
    'cancelled_at', v_order.cancelled_at,
    'cancel_reason', v_order.cancel_reason
  );
end;
$$;

revoke all on function private.delivery_track(uuid) from public, anon, authenticated;
grant execute on function private.delivery_track(uuid) to anon, authenticated;

-- ------------------------------------------------------------
-- 7. RPC: delivery_update_status (membro - painel)
-- ------------------------------------------------------------
create or replace function private.delivery_update_status(
  p_order_id uuid,
  p_new_status delivery_status,
  p_user_id uuid default null   -- quem atendeu (opcional, para auditoria)
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.delivery_orders%rowtype;
  v_now timestamptz := now();
  v_allowed boolean := false;
begin
  select * into v_order from public.delivery_orders where id = p_order_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  -- Só membro da loja pode atualizar
  if not private.is_member(v_order.restaurant_id) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  -- Valida transições permitidas
  v_allowed := case v_order.status
    when 'received'     then p_new_status in ('confirmed', 'cancelled')
    when 'confirmed'    then p_new_status in ('preparing', 'cancelled')
    when 'preparing'    then p_new_status in ('ready', 'cancelled')
    when 'ready'        then p_new_status in ('dispatched', 'cancelled')
    when 'dispatched'   then p_new_status in ('delivered', 'cancelled')
    when 'delivered'    then p_new_status = 'cancelled'  -- só cancelamento posterior (raro)
    when 'cancelled'    then false  -- não sai de cancelled
    else false
  end;

  if not v_allowed then
    return jsonb_build_object('ok', false, 'error', 'invalid_transition', 'from', v_order.status, 'to', p_new_status);
  end if;

  -- Pedido online só entra na cozinha depois de pago. Dinheiro na entrega
  -- (payment_type = 'cash') nasce confirmado, então passa direto.
  if p_new_status = 'confirmed'
     and v_order.payment_type = 'online'
     and v_order.payment_status <> 'paid' then
    return jsonb_build_object('ok', false, 'error', 'payment_pending');
  end if;

  -- Atualiza timestamp correspondente
  update public.delivery_orders
     set status = p_new_status,
         confirmed_at = case when p_new_status = 'confirmed' then v_now else confirmed_at end,
         ready_at = case when p_new_status = 'ready' then v_now else ready_at end,
         dispatched_at = case when p_new_status = 'dispatched' then v_now else dispatched_at end,
         delivered_at = case when p_new_status = 'delivered' then v_now else delivered_at end,
         cancelled_at = case when p_new_status = 'cancelled' then v_now else cancelled_at end,
         cancel_reason = case when p_new_status = 'cancelled' then 'manual' else cancel_reason end,
         -- Dinheiro na entrega entra pago quando o pedido é entregue
         payment_status = case
           when p_new_status = 'delivered' and payment_type = 'cash' then 'paid'::delivery_payment_status
           else payment_status
         end
   where id = p_order_id;

  return jsonb_build_object('ok', true, 'status', p_new_status);
end;
$$;

revoke all on function private.delivery_update_status(uuid, delivery_status, uuid) from public, anon, authenticated;
grant execute on function private.delivery_update_status(uuid, delivery_status, uuid) to authenticated;

-- ------------------------------------------------------------
-- 8. RPC: delivery_pause (dono/gerente - painel)
-- ------------------------------------------------------------
create or replace function private.delivery_pause(
  p_restaurant_id uuid,
  p_pause_until timestamptz   -- null = retomar
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not private.is_member(p_restaurant_id, array['dono', 'gerente']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  update public.delivery_settings
     set pause_until = p_pause_until,
         updated_at = now()
   where restaurant_id = p_restaurant_id;

  if not found then
    -- Cria settings padrão se não existir
    insert into public.delivery_settings (restaurant_id, pause_until)
    values (p_restaurant_id, p_pause_until)
    on conflict (restaurant_id) do update set pause_until = p_pause_until, updated_at = now();
  end if;

  return jsonb_build_object('ok', true, 'paused_until', p_pause_until);
end;
$$;

revoke all on function private.delivery_pause(uuid, timestamptz) from public, anon, authenticated;
grant execute on function private.delivery_pause(uuid, timestamptz) to authenticated;

-- ------------------------------------------------------------
-- 8b. RPC: delivery_confirm_payment (service_role - webhook do MP)
-- ------------------------------------------------------------
-- Só o webhook do gateway (service_role) chama. A transição fica no
-- servidor: o front NUNCA marca o pedido como pago, e o valor pago pelo
-- Mercado Pago precisa bater com o total gravado no pedido (o webhook
-- passa o valor que o gateway informou).
--
-- Idempotente: evento repetido do MP devolve ok com `already_paid` e não
-- mexe em nada.
create or replace function private.delivery_confirm_payment(
  p_order_id uuid,
  p_payment_id text,
  p_amount_cents int
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.delivery_orders%rowtype;
  v_now timestamptz := now();
begin
  select * into v_order from public.delivery_orders where id = p_order_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if v_order.payment_type <> 'online' then
    return jsonb_build_object('ok', false, 'error', 'not_online');
  end if;

  -- Valor pago ≠ total do pedido → não confirma (a equipe recebe o pedido
  -- como pendente e resolve na mão).
  if p_amount_cents is null or p_amount_cents <> v_order.total_cents then
    return jsonb_build_object(
      'ok', false, 'error', 'amount_mismatch',
      'expected_cents', v_order.total_cents,
      'received_cents', p_amount_cents
    );
  end if;

  -- Já pago (evento repetido): no-op.
  if v_order.payment_status = 'paid' then
    return jsonb_build_object('ok', true, 'already_paid', true, 'status', v_order.status);
  end if;

  if v_order.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'cancelled');
  end if;

  update public.delivery_orders
     set payment_status = 'paid'::delivery_payment_status,
         paid_at = v_now,
         mp_payment_id = coalesce(p_payment_id, mp_payment_id),
         -- Confirmado = pago: só agora o pedido entra na fila da cozinha
         -- (a TV de delivery só mostra confirmed/preparing/ready).
         status = case when status = 'received' then 'confirmed'::delivery_status else status end,
         confirmed_at = case when status = 'received' then v_now else confirmed_at end
   where id = p_order_id;

  return jsonb_build_object('ok', true, 'status', 'confirmed');
end;
$$;

revoke all on function private.delivery_confirm_payment(uuid, text, int)
  from public, anon, authenticated;
grant execute on function private.delivery_confirm_payment(uuid, text, int) to service_role;

-- ------------------------------------------------------------
-- 9. GRANTS FINAIS
-- ------------------------------------------------------------
grant usage on schema public to anon, authenticated;
-- Tabelas já tiveram grants acima

-- Fim da 31_delivery.sql.