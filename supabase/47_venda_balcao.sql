-- ============================================================
-- QR Mesa Cardápio - 47_venda_balcao.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE - Venda de balcão (caixa sem abrir mesa):
--   1. `restaurant_tables.is_counter` + mesa oculta "Balcão" (number = 0)
--      por restaurante (backfill + trigger para novos restaurantes).
--   2. RLS: a mesa de balcão nunca aparece para cliente/anon, nem pedidos,
--      contas ou transações dela vazam pelo QR.
--   3. Limite de mesas do plano Básico ignora a mesa de balcão.
--   4. `private.create_order` recriada: isenta a mesa de balcão do gate de
--      plano (pedidos de equipe) e do rate limit de 8/60s, mantendo todas as
--      demais validações de mesa/catálogo/estoque/PIN (balcão exige equipe).
--   5. RPC atômica `private.counter_sale`: cria o pedido e fecha a conta na
--      mesma transação, sem taxa de serviço, com idempotência e rollback
--      completo se o pagamento falhar.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. Coluna + regra de numeração + uma mesa de balcão por restaurante
-- ------------------------------------------------------------
alter table public.restaurant_tables
  add column if not exists is_counter boolean not null default false;

comment on column public.restaurant_tables.is_counter is
  'Mesa técnica oculta do balcão (number = 0), usada pela venda rápida do caixa.';

-- A grant de coluna do anon (migração 16) não inclui colunas novas. A policy
-- tables_select/orders_insert citam is_counter para esconder a linha técnica;
-- sem esta grant o Postgres recusaria a avaliação da policy para anon. Não há
-- vazamento: para não-membro a policy só devolve mesas físicas ativas.
grant select (is_counter) on public.restaurant_tables to anon;

do $$
begin
  -- O check inline de number > 0 (01_schema) vira `restaurant_tables_number_check`.
  if exists (
    select 1
      from pg_constraint
     where conname = 'restaurant_tables_number_check'
       and conrelid = 'public.restaurant_tables'::regclass
  ) then
    alter table public.restaurant_tables
      drop constraint restaurant_tables_number_check;
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'tables_number_counter_check'
       and conrelid = 'public.restaurant_tables'::regclass
  ) then
    alter table public.restaurant_tables
      add constraint tables_number_counter_check
      check ((is_counter and number = 0) or (not is_counter and number > 0));
  end if;
end $$;

create unique index if not exists idx_tables_one_counter_per_restaurant
  on public.restaurant_tables (restaurant_id)
  where is_counter;

-- ------------------------------------------------------------
-- 2. Limite de mesas do plano ignora a mesa de balcão
--    (recria a função da migração 25 com o early return para is_counter)
-- ------------------------------------------------------------
create or replace function private.enforce_table_limit()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_plan   text;
  v_limit  int := 15;
  v_active int;
begin
  -- Mesa técnica do balcão não é mesa de salão: nunca conta nem bloqueia.
  if new.is_counter then
    return new;
  end if;

  -- mesa inativa não conta e update que não liga mesa não passa por aqui
  if not new.active then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.active then
    return new;
  end if;

  select plan into v_plan
    from public.restaurants
   where id = new.restaurant_id
     for update;

  if v_plan is null then
    return new; -- linha sumiu: a FK (23503) reporta depois
  end if;
  if lower(v_plan) = 'profissional' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    select count(*) into v_active
      from public.restaurant_tables
     where restaurant_id = new.restaurant_id
       and active
       and not is_counter;
  else
    select count(*) into v_active
      from public.restaurant_tables
     where restaurant_id = new.restaurant_id
       and active
       and not is_counter
       and id <> old.id;
  end if;

  if v_active >= v_limit then
    raise exception 'Seu plano permite até % mesas ativas. Desative uma mesa para ativar outra.', v_limit
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_table_limit on public.restaurant_tables;
create trigger trg_table_limit
  before insert or update on public.restaurant_tables
  for each row
  execute function private.enforce_table_limit();

-- ------------------------------------------------------------
-- 3. Backfill: toda loja existente ganha sua mesa técnica de balcão
--    (somente após o trigger de limite já ignorar is_counter)
-- ------------------------------------------------------------
insert into public.restaurant_tables (restaurant_id, number, seats, location, active, is_counter)
select r.id, 0, 1, 'Balcão',
       (r.deleted_at is null and coalesce(r.status, '') <> 'excluido'),
       true
  from public.restaurants r
 where not exists (
   select 1 from public.restaurant_tables t
    where t.restaurant_id = r.id and t.is_counter = true
 )
on conflict (restaurant_id, number) do update
  set is_counter = true;

-- Novos restaurantes ganham a mesa de balcão automaticamente.
create or replace function private.create_counter_table_for_restaurant()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.restaurant_tables (restaurant_id, number, seats, location, active, is_counter)
  values (new.id, 0, 1, 'Balcão', true, true)
  on conflict (restaurant_id, number) do update
    set is_counter = true;
  return new;
end;
$$;

drop trigger if exists trg_restaurant_counter_table on public.restaurants;
create trigger trg_restaurant_counter_table
  after insert on public.restaurants
  for each row
  execute function private.create_counter_table_for_restaurant();

-- ------------------------------------------------------------
-- 4. RLS: balcão invisível para clientes/anon
-- ------------------------------------------------------------
drop policy if exists tables_select on public.restaurant_tables;
create policy tables_select on public.restaurant_tables
  for select to anon, authenticated
  using (
    (not is_counter and active = true)
    or private.is_member(restaurant_id)
  );

-- Migração 20: leitura direta de pedidos é só do membro autenticado (o
-- cliente lê a própria mesa pela RPC private.table_orders com qr_secret).
-- Reafirmamos o corpo atual para não regredir a policy ao rodar a 47.
drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders
  for select to authenticated
  using (private.is_member(restaurant_id));

drop policy if exists orders_insert on public.orders;
create policy orders_insert on public.orders
  for insert to anon, authenticated
  with check (
    exists (
      select 1 from public.restaurant_tables t
      where t.id = table_id
        and t.restaurant_id = orders.restaurant_id
        and t.active = true
        and not t.is_counter
    )
  );

-- Migração 20 removeu a leitura anon direta de contas/transações (o cliente
-- usa private.table_bill com qr_secret). A 47 NÃO recria essas policies; os
-- drops idempotentes garantem o estado fechado mesmo em banco legado.
drop policy if exists bills_select_qr on public.bills;
drop policy if exists payment_transactions_select_qr on public.payment_transactions;

-- ------------------------------------------------------------
-- 5. open_table_session não abre a mesa técnica pelo número 0
--    (corpo igual ao da migração 16 + `not is_counter`)
-- ------------------------------------------------------------
create or replace function private.open_table_session(
  p_slug text,
  p_table_number integer,
  p_pin text default null,
  p_qr_key uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant_id uuid;
  v_table_id uuid;
  v_active boolean;
  v_rows int;
  v_pin text;
  v_secret uuid;
  v_member boolean;
begin
  select id into v_restaurant_id
  from public.restaurants
  where slug = p_slug;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'restaurant_not_found');
  end if;

  select id, active, qr_secret into v_table_id, v_active, v_secret
  from public.restaurant_tables
  where restaurant_id = v_restaurant_id
    and number = p_table_number
    and not is_counter;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  -- S11: quem não é membro precisa trazer o segredo do QR impresso.
  v_member := private.is_member(v_restaurant_id);
  if not v_member and p_qr_key is distinct from v_secret then
    return jsonb_build_object('ok', false, 'error', 'invalid_qr_key');
  end if;

  -- Gera PIN se não veio (ou veio vazio: '' não é um código válido, S9)
  v_pin := coalesce(nullif(p_pin, ''), lpad(floor(random() * 10000)::text, 4, '0'));
  if v_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  insert into public.table_pins (table_id, pin_code)
  values (v_table_id, v_pin)
  on conflict (table_id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return jsonb_build_object('ok', false, 'error', 'already_open');
  end if;

  update public.restaurant_tables
     set session_active = true,
         session_opened_by = '',
         session_opened_at = now(),
         session_expires_at = now() + interval '15 minutes',
         session_close_reason = null
   where id = v_table_id;

  return jsonb_build_object('ok', true, 'pin', v_pin, 'table_number', p_table_number);
end;
$$;

revoke all on function private.open_table_session(text, integer, text, uuid)
  from public, anon, authenticated;
grant execute on function private.open_table_session(text, integer, text, uuid)
  to anon, authenticated;

-- ------------------------------------------------------------
-- 6. private.create_order (corpo da migração 40)
--    Mudanças:
--      - is_counter=true: só membro da equipe (nunca cliente/anon);
--      - is_counter=true: pula rate limit 8/60s e gate de plano;
--      - todo o resto (catálogo S11, adicionais 27, estoque 07, PIN 11,
--        idempotência 30, rotas 40) permanece idêntico.
-- ------------------------------------------------------------
create or replace function private.create_order(
  p_table_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_items jsonb,
  p_pin text,
  p_gps_unverified boolean,
  p_request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_active boolean;
  v_is_counter boolean := false;
  v_member boolean;
  v_check jsonb;
  v_total numeric := 0;
  v_recent numeric := 0;
  v_limit numeric := 0;
  v_reasons text[] := array[]::text[];
  v_requires boolean := false;
  v_order_id uuid;
  v_item_id uuid;
  v_elem jsonb;
  v_extra jsonb;
  v_product_id uuid;
  v_extra_id uuid;
  v_unit_price numeric;
  v_product_name text;
  v_extra_price numeric;
  v_extra_name text;
  v_qty int;
  v_catalog_total numeric := 0;
  v_item_route text;
begin
  select restaurant_id, active, is_counter into v_restaurant, v_active, v_is_counter
    from public.restaurant_tables where id = p_table_id;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  -- Balcão é venda interna do caixa: cliente do QR nunca cria pedido nele.
  if v_is_counter and not private.is_member(v_restaurant) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  -- RATE LIMIT: 8 pedidos por mesa em 60 segundos. A mesa técnica de balcão
  -- fica de fora - o caixa pode registrar várias vendas rápidas em sequência.
  if not v_is_counter and (
    select count(*) from public.orders
     where table_id = p_table_id
       and created_at > now() - interval '60 seconds'
  ) >= 8 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty_cart');
  end if;

  -- PIN (D1): membro do restaurante (painel) entra sem PIN.
  v_member := private.is_member(v_restaurant);
  if not v_member then
    v_check := private._check_pin(p_table_id, p_pin);
    if coalesce(v_check ->> 'ok', 'false') <> 'true' then
      return v_check;
    end if;
  end if;

  -- GATE DE PLANO: pedido de EQUIPE só existe no Profissional, exceto na
  -- venda de balcão, que precisa funcionar nos dois planos.
  if v_member and not v_is_counter and coalesce(
       (select plan from public.restaurants where id = v_restaurant), 'basico'
     ) <> 'profissional'
  then
    return jsonb_build_object('ok', false, 'error', 'plan_required');
  end if;

  -- IDEMPOTÊNCIA: retry do mesmo envio (mesma request_id da MESMA loja)
  -- devolve o pedido já criado em vez de duplicar.
  if p_request_id is not null then
    select id into v_order_id
      from public.orders
     where restaurant_id = v_restaurant
       and request_id = p_request_id;
    if found then
      return jsonb_build_object('ok', true, 'order_id', v_order_id, 'duplicate', true);
    end if;
  end if;

  -- VALIDAÇÃO DE CATÁLOGO (S11): preço/nome sempre vêm do banco.
  for v_elem in select * from jsonb_array_elements(p_items)
  loop
    v_product_id := nullif(v_elem ->> 'product_id', '')::uuid;
    v_qty := coalesce((v_elem ->> 'quantity')::int, 0);
    if v_qty < 1 or v_qty > 99 then
      return jsonb_build_object('ok', false, 'error', 'invalid_item');
    end if;

    if v_product_id is null then
      if not v_member then
        return jsonb_build_object('ok', false, 'error', 'invalid_item');
      end if;
      v_unit_price := coalesce((v_elem ->> 'unit_price')::numeric, 0);
      v_product_name := left(coalesce(v_elem ->> 'name', 'Item'), 200);
    else
      select name, price into v_product_name, v_unit_price
        from public.products
       where id = v_product_id
         and restaurant_id = v_restaurant
         and available;
      if not found then
        return jsonb_build_object('ok', false, 'error', 'invalid_item');
      end if;
      v_product_name := left(coalesce(v_product_name, 'Item'), 200);
    end if;

    for v_extra in
      select * from jsonb_array_elements(
        case when jsonb_typeof(v_elem -> 'extras') = 'array'
             then (v_elem -> 'extras') else '[]'::jsonb end)
    loop
      v_extra_id := nullif(v_extra ->> 'extra_id', '')::uuid;
      if v_extra_id is null then
        if not v_member then
          return jsonb_build_object('ok', false, 'error', 'invalid_item');
        end if;
        v_extra_price := 0;
      else
        select name, price into v_extra_name, v_extra_price
          from public.product_extras
         where id = v_extra_id
           and restaurant_id = v_restaurant
           and available;
        if not found then
          return jsonb_build_object('ok', false, 'error', 'invalid_item');
        end if;
        if v_product_id is not null and not exists (
             select 1 from public.product_extra_links
              where product_id = v_product_id
                and extra_id = v_extra_id
                and restaurant_id = v_restaurant)
        then
          return jsonb_build_object('ok', false, 'error', 'invalid_item');
        end if;
        v_catalog_total := v_catalog_total + (v_extra_price * v_qty);
      end if;
    end loop;

    v_catalog_total := v_catalog_total + (v_unit_price * v_qty);
  end loop;

  v_total := v_catalog_total;

  select coalesce(sum(coalesce(oi.unit_price, 0) * coalesce(oi.quantity, 0)), 0)
    into v_recent
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
   where o.table_id = p_table_id
     and o.created_at > now() - interval '10 minutes';

  select coalesce((security_settings ->> 'highValueThreshold')::numeric, 0)
    into v_limit
    from public.restaurants where id = v_restaurant;
  if v_limit is null or v_limit <= 0 then
    v_limit := 0;
  end if;

  -- Só pedido de cliente é flaggado (D16).
  if not v_member then
    if v_limit > 0 and v_total >= v_limit then
      v_reasons := v_reasons || 'value';
    end if;
    if v_limit > 0 and v_recent >= v_limit then
      v_reasons := v_reasons || 'accumulated';
    end if;
    if p_gps_unverified is true then
      v_reasons := v_reasons || 'gps';
    end if;
    v_requires := coalesce(array_length(v_reasons, 1), 0) > 0;
  end if;

  begin
    insert into public.orders (
      id, restaurant_id, table_id, customer_name, customer_phone, status,
      gps_unverified, requires_confirmation, confirmation_reason,
      request_id
    ) values (
      gen_random_uuid(), v_restaurant, p_table_id,
      coalesce(nullif(trim(p_customer_name), ''), 'Cliente'),
      nullif(trim(coalesce(p_customer_phone, '')), ''),
      'received',
      coalesce(p_gps_unverified, false),
      v_requires,
      array_to_string(v_reasons, '+'),
      p_request_id
    )
    returning id into v_order_id;

    for v_elem in select value from jsonb_array_elements(p_items) loop
      v_item_id := gen_random_uuid();
      v_product_id := nullif(v_elem ->> 'product_id', '')::uuid;
      v_qty := greatest(coalesce((v_elem ->> 'quantity')::int, 1), 1);

      if v_product_id is null then
        v_product_name := left(coalesce(v_elem ->> 'name', 'Item'), 200);
        v_unit_price := coalesce((v_elem ->> 'unit_price')::numeric, 0);
        v_item_route := 'cozinha';
      else
        select name, price, route into v_product_name, v_unit_price, v_item_route
          from public.products
         where id = v_product_id and restaurant_id = v_restaurant and available;
      end if;

      insert into public.order_items (
        id, order_id, product_id, name, unit_price, quantity, note, doneness, route
      ) values (
        v_item_id,
        v_order_id,
        v_product_id,
        coalesce(v_product_name, 'Item'),
        coalesce(v_unit_price, 0),
        v_qty,
        coalesce(v_elem ->> 'note', ''),
        nullif(v_elem ->> 'doneness', ''),
        coalesce(v_item_route, 'cozinha')
      );

      for v_extra in select value from jsonb_array_elements(
        case when jsonb_typeof(v_elem -> 'extras') = 'array'
             then (v_elem -> 'extras') else '[]'::jsonb end)
      loop
        v_extra_id := nullif(v_extra ->> 'extra_id', '')::uuid;
        if v_extra_id is null then
          v_extra_name := left(coalesce(v_extra ->> 'name', 'Extra'), 200);
          v_extra_price := coalesce((v_extra ->> 'price')::numeric, 0);
        else
          select name, price into v_extra_name, v_extra_price
            from public.product_extras
           where id = v_extra_id and restaurant_id = v_restaurant and available;
        end if;

        insert into public.order_item_extras (order_item_id, extra_id, name, price)
        values (
          v_item_id,
          v_extra_id,
          coalesce(v_extra_name, 'Extra'),
          coalesce(v_extra_price, 0)
        )
        on conflict (order_item_id, name) do nothing;
      end loop;
    end loop;
  exception
    when unique_violation then
      if p_request_id is not null then
        select id into v_order_id
          from public.orders
         where restaurant_id = v_restaurant
           and request_id = p_request_id;
        if v_order_id is not null then
          return jsonb_build_object('ok', true, 'order_id', v_order_id, 'duplicate', true);
        end if;
      end if;
      return jsonb_build_object('ok', false, 'error', 'db');
    when others then
      if sqlerrm like '%Estoque insuficiente%' then
        return jsonb_build_object('ok', false, 'error', 'stock');
      end if;
      return jsonb_build_object('ok', false, 'error', 'db');
  end;

  update public.restaurant_tables
     set session_expires_at = null
   where id = p_table_id and session_active;

  return jsonb_build_object('ok', true, 'order_id', v_order_id);
end;
$$;

revoke all on function private.create_order(uuid, text, text, jsonb, text, boolean, uuid)
  from public, anon, authenticated;
grant execute on function private.create_order(uuid, text, text, jsonb, text, boolean, uuid)
  to anon, authenticated;

-- ------------------------------------------------------------
-- 7. Venda de balcão atômica
--    - Só dono/gerente/caixa;
--    - Itens precisam ser produtos do catálogo (sem item avulso com preço livre);
--    - Advisory lock na mesa técnica serializa vendas simultâneas;
--    - Idempotência por p_idem: replay devolve a conta original;
--    - Ordem + conta + pagamento numa subtransação: qualquer recusa do
--      pagamento (ex.: troco negativo, Pix sem chave, estoque) desfaz o pedido.
-- ------------------------------------------------------------
create or replace function private.counter_sale(
  p_restaurant_id uuid,
  p_items jsonb,
  p_method text default 'cash',
  p_received numeric default null,
  p_idem text default null,
  p_customer_name text default null,
  p_integration text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_table_id uuid;
  v_active boolean;
  v_idem text := nullif(trim(coalesce(p_idem, '')), '');
  v_request_id uuid;
  v_name text := coalesce(nullif(trim(coalesce(p_customer_name, '')), ''), 'Balcão');
  v_order jsonb;
  v_order_id uuid;
  v_bill jsonb;
  v_existing_bill uuid;
  v_detail text;
  v_elem jsonb;
begin
  if p_restaurant_id is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if not private.is_member(p_restaurant_id, array['dono', 'gerente', 'caixa']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  select id, active into v_table_id, v_active
    from public.restaurant_tables
   where restaurant_id = p_restaurant_id
     and is_counter = true
   limit 1;
  if v_table_id is null or v_active is not true then
    return jsonb_build_object('ok', false, 'error', 'counter_unavailable');
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty_cart');
  end if;
  for v_elem in select value from jsonb_array_elements(p_items) loop
    if nullif(v_elem ->> 'product_id', '') is null then
      return jsonb_build_object('ok', false, 'error', 'invalid_item');
    end if;
  end loop;

  if v_idem is null then
    v_idem := gen_random_uuid()::text;
  end if;
  v_request_id := md5(v_idem)::uuid;

  -- Replay rápido antes de esperar lock.
  select pt.bill_id into v_existing_bill
    from public.payment_transactions pt
   where pt.restaurant_id = p_restaurant_id
     and pt.idempotency_key = v_idem
   limit 1;
  if v_existing_bill is not null then
    select bo.order_id into v_order_id
      from public.bill_orders bo
     where bo.bill_id = v_existing_bill
     limit 1;
    return private._bill_payload(v_existing_bill)
      || jsonb_build_object('order_id', v_order_id, 'idempotent', true);
  end if;

  perform pg_advisory_xact_lock(hashtext(v_table_id::text));

  -- Outra venda com a mesma chave pode ter concluído enquanto esperávamos.
  v_existing_bill := null;
  select pt.bill_id into v_existing_bill
    from public.payment_transactions pt
   where pt.restaurant_id = p_restaurant_id
     and pt.idempotency_key = v_idem
   limit 1;
  if v_existing_bill is not null then
    select bo.order_id into v_order_id
      from public.bill_orders bo
     where bo.bill_id = v_existing_bill
     limit 1;
    return private._bill_payload(v_existing_bill)
      || jsonb_build_object('order_id', v_order_id, 'idempotent', true);
  end if;

  -- Venda atômica nunca deixa conta/pedido aberto no balcão; se houver algo
  -- pendente (ex.: chamada manual externa), recusa em vez de misturar contas.
  if exists (
    select 1 from public.bills
     where table_id = v_table_id and status = 'aberta'
  ) or exists (
    select 1 from public.orders
     where table_id = v_table_id and status in ('received', 'preparing', 'ready')
  ) then
    return jsonb_build_object('ok', false, 'error', 'counter_busy');
  end if;

  begin
    v_order := private.create_order(
      v_table_id,
      v_name,
      null,
      p_items,
      null,
      false,
      v_request_id
    );
    if coalesce(v_order ->> 'ok', 'false') <> 'true' then
      return v_order;
    end if;
    v_order_id := nullif(v_order ->> 'order_id', '')::uuid;

    v_bill := private.close_bill(
      p_table_id => v_table_id,
      p_scope => 'mesa',
      p_person => null,
      p_service_fee => false,
      p_discount => 0,
      p_tip => 0,
      p_coupon_code => null,
      p_method => coalesce(nullif(trim(coalesce(p_method, '')), ''), 'cash'),
      p_amount => null,
      p_received => p_received,
      p_idem => v_idem,
      p_status => 'approved',
      p_integration => p_integration
    );

    if coalesce(v_bill ->> 'ok', 'false') <> 'true' then
      raise exception using
        errcode = '45000',
        message = 'counter_sale_payment_failed',
        detail = coalesce(v_bill::text, '{"ok":false,"error":"db"}');
    end if;

    return v_bill || jsonb_build_object('order_id', v_order_id);
  exception
    when sqlstate '45000' then
      -- A subtransação já desfez pedido/itens/estoque/conta; devolve a recusa
      -- estruturada do close_bill para o caixa mostrar ao operador.
      get stacked diagnostics v_detail = pg_exception_detail;
      if v_detail is not null and v_detail <> '' then
        begin
          return v_detail::jsonb;
        exception
          when others then
            return jsonb_build_object('ok', false, 'error', 'db');
        end;
      end if;
      return jsonb_build_object('ok', false, 'error', 'db');
  end;
end;
$$;

revoke all on function private.counter_sale(uuid, jsonb, text, numeric, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function private.counter_sale(uuid, jsonb, text, numeric, text, text, text)
  to authenticated, service_role;

commit;

-- Fim do 47_venda_balcao.sql.
