-- ============================================================
-- QR Mesa Cardápio - 33_delivery_coupon.sql
-- Opção A (A1 + A2) do plano docs/analise-melhorias-cardapio.md
--
-- A1. Tempo estimado de preparo na tela de acompanhamento:
--     `private.delivery_track` passa a devolver `prep_time_min`
--     (vem de delivery_settings, já configurável no Manager).
--
-- A2. Cupom de desconto no delivery próprio:
--     - delivery_orders ganha discount_cents / coupon_id / coupon_code
--     - helper `private.coupon_resolve` valida o cupom (anon, sem gate de
--       membro) e calcula o desconto em centavos - fonte única de verdade
--     - `private.delivery_create_order` aceita p_coupon_code e aplica o
--       desconto ANTES de gravar o total (preço SEMPRE recalculado no
--       servidor - regra inegociável)
--     - `private.delivery_coupon_preview` devolve a prévia do desconto pro
--       cliente ver "Cupom X: -R$ Y" antes de finalizar
--
-- Regras mantidas:
--   - Nome/preço do item são snapshot do catálogo (nada muda aqui).
--   - Desconto nunca passa do subtotal (total >= 0).
--   - Cupom inválido/expirado/estourado é recusado pelo servidor.
-- ============================================================

-- ------------------------------------------------------------
-- 1. COLUNAS DE CUPOM EM delivery_orders
--    discount_cents = quanto foi abatido do subtotal (0 = sem cupom).
--    coupon_id/coupon_code = referência + snapshot do código usado.
-- ------------------------------------------------------------
alter table public.delivery_orders
  add column if not exists discount_cents int not null default 0,
  add column if not exists coupon_id uuid references public.coupons (id) on delete set null,
  add column if not exists coupon_code text;

-- ------------------------------------------------------------
-- 2. HELPER: private.coupon_resolve (fonte única da validação)
--    Roda como SECURITY DEFINER (postgres) - lê public.coupons ignorando
--    RLS, então funciona para o anon que cria o pedido.
--    NÃO incrementa times_used: quem incrementa é o chamador (create_order),
--    assim a prévia (preview) não consume o limite do cupom.
--
--    p_subtotal_cents: subtotal do pedido em centavos (para checar
--    min_order_value e calcular o desconto percentual).
--
--    Retorno ok:  {ok:true, coupon_id, discount_cents, discount_type,
--                  discount_value, max_discount_amount, min_order_value}
--    Retorno erro:{ok:false, error:'coupon_invalid'|'coupon_expired'|
--                  'coupon_limit'}
-- ------------------------------------------------------------
create or replace function private.coupon_resolve(
  p_restaurant_id uuid,
  p_code text,
  p_subtotal_cents int default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c public.coupons%rowtype;
  v_code text := nullif(trim(coalesce(p_code, '')), '');
  v_sub int := greatest(coalesce(p_subtotal_cents, 0), 0);
  v_discount int := 0;
begin
  if v_code is null then
    return jsonb_build_object('ok', false, 'error', 'coupon_invalid');
  end if;

  select * into c
    from public.coupons
   where restaurant_id = p_restaurant_id
     and upper(code) = upper(v_code);
  if not found or c.is_active is not true then
    return jsonb_build_object('ok', false, 'error', 'coupon_invalid');
  end if;
  if now() < c.valid_from or now() > c.valid_until then
    return jsonb_build_object('ok', false, 'error', 'coupon_expired');
  end if;
  if c.usage_limit is not null and c.times_used >= c.usage_limit then
    return jsonb_build_object('ok', false, 'error', 'coupon_limit');
  end if;
  if c.min_order_value > 0 and (v_sub::numeric / 100) < c.min_order_value then
    return jsonb_build_object(
      'ok', false, 'error', 'coupon_invalid',
      'min_order_value', c.min_order_value
    );
  end if;

  -- Desconto em centavos, sempre capped no subtotal (total nunca negativo).
  if c.discount_type = 'percentage' then
    v_discount := round(v_sub * c.discount_value / 100)::int;
    if c.max_discount_amount is not null then
      v_discount := least(v_discount, round(c.max_discount_amount * 100)::int);
    end if;
  else -- fixed (valor em reais)
    v_discount := round(c.discount_value * 100)::int;
  end if;
  v_discount := least(greatest(v_discount, 0), v_sub);

  return jsonb_build_object(
    'ok', true,
    'coupon_id', c.id,
    'discount_cents', v_discount,
    'discount_type', c.discount_type,
    'discount_value', c.discount_value,
    'max_discount_amount', c.max_discount_amount,
    'min_order_value', c.min_order_value
  );
end;
$$;

revoke all on function private.coupon_resolve(uuid, text, int) from public, anon, authenticated;
-- Só as RPCs de delivery (create/preview) usam; ninguém chama direto.

-- ------------------------------------------------------------
-- 3. PRÉVIA DO CUPOM (anon) - o cliente vê o desconto antes de pedir.
--    Não grava nada e não consome o limite do cupom.
-- ------------------------------------------------------------
create or replace function private.delivery_coupon_preview(
  p_restaurant_id uuid,
  p_code text,
  p_subtotal_cents int default 0
)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select private.coupon_resolve(p_restaurant_id, p_code, p_subtotal_cents);
$$;

revoke all on function private.delivery_coupon_preview(uuid, text, int) from public;
grant execute on function private.delivery_coupon_preview(uuid, text, int) to anon, authenticated;

-- ------------------------------------------------------------
-- 4. delivery_create_order + cupom
--    Recriada com o parâmetro extra p_coupon_code (default null → chamadas
--    antigas de 12 argumentos continuam valendo). O desconto é aplicado
--    aqui, no servidor, antes de gravar subtotal/total.
-- ------------------------------------------------------------
drop function if exists private.delivery_create_order(
  uuid, uuid, text, text, text, text, numeric, numeric, jsonb,
  delivery_payment_type, text, int
);

create or replace function private.delivery_create_order(
  p_restaurant_id uuid,
  p_zone_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_address text,
  p_lat numeric,
  p_lng numeric,
  p_items jsonb,                      -- [{product_id, quantity, note, doneness, extras:[{extra_id}]}]
  p_payment_type delivery_payment_type,
  p_delivery_type text,               -- 'delivery' | 'takeout'
  p_change_for_cents int,             -- null se não cash
  p_coupon_code text default null     -- A2: cupom de desconto (opcional)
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
  v_discount_cents int := 0;
  v_coupon_id uuid;
  v_coupon_code text;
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
  v_coupon jsonb;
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

  -- 3. Horário de funcionamento (validação completa no front; aqui fail-fast)
  null;

  -- 4. Zona / taxa / mínimo
  v_delivery_type := case when p_delivery_type = 'takeout' then 'takeout' else 'delivery' end;
  if v_delivery_type = 'delivery' then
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

  -- 7. Mínimo do pedido (calculado ANTES do cupom: o mínimo é sobre o subtotal)
  if v_subtotal_cents < v_min_order_cents then
    return jsonb_build_object('ok', false, 'error', 'min_order', 'min_cents', v_min_order_cents);
  end if;

  -- 7b. Cupom de desconto (A2). Validado e aplicado AQUI, no servidor.
  --     Se o código vier vazio/nulo, nada acontece (pedido sem desconto).
  v_coupon_code := nullif(trim(coalesce(p_coupon_code, '')), '');
  if v_coupon_code is not null then
    v_coupon := private.coupon_resolve(p_restaurant_id, v_coupon_code, v_subtotal_cents);
    -- `->>` devolve text; comparar com IS NOT TRUE daria erro de tipo.
    -- `is distinct from 'true'` é null-safe: entra no ramo de erro quando ok
    -- é 'false' ou ausente, e segue quando ok = 'true'.
    if (v_coupon ->> 'ok') is distinct from 'true' then
      -- Propaga o motivo (coupon_invalid / coupon_expired / coupon_limit)
      return jsonb_build_object('ok', false, 'error', v_coupon ->> 'error');
    end if;
    v_discount_cents := (v_coupon ->> 'discount_cents')::int;
    v_coupon_id := (v_coupon ->> 'coupon_id')::uuid;
    -- Snapshot do código (o cupom pode ser renomeado/apagado depois)
    update public.coupons set times_used = times_used + 1 where id = v_coupon_id;
  end if;

  -- 8. Total = subtotal - desconto + taxa (nunca negativo)
  v_total_cents := greatest(v_subtotal_cents - v_discount_cents + v_fee_cents, 0);

  -- 9. Cria pedido
  insert into public.delivery_orders (
    restaurant_id, zone_id, delivery_type, customer_name, customer_phone, customer_email,
    address, lat, lng, status, payment_type, payment_status,
    subtotal_cents, delivery_fee_cents, discount_cents, coupon_id, coupon_code,
    total_cents, change_for_cents
  ) values (
    p_restaurant_id, p_zone_id, v_delivery_type::delivery_order_type,
    p_customer_name, p_customer_phone, nullif(p_customer_email, ''), p_address,
    p_lat, p_lng,
    case when p_payment_type = 'online' then 'received'::delivery_status else 'confirmed'::delivery_status end,
    p_payment_type,
    case when p_payment_type = 'online' then 'pending'::delivery_payment_status else 'paid'::delivery_payment_status end,
    v_subtotal_cents, v_fee_cents, v_discount_cents, v_coupon_id, v_coupon_code,
    v_total_cents, p_change_for_cents
  ) returning id, tracking_token into v_order_id, v_token;

  -- 9b. Grava os itens (snapshot do catálogo no momento do pedido)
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

  return jsonb_build_object(
    'ok', true,
    'order_id', v_order_id,
    'tracking_token', v_token,
    'subtotal_cents', v_subtotal_cents,
    'fee_cents', v_fee_cents,
    'discount_cents', v_discount_cents,
    'coupon_code', v_coupon_code,
    'total_cents', v_total_cents,
    'prep_time_min', v_settings.prep_time_min,
    'payment_type', p_payment_type,
    'delivery_type', v_delivery_type
  );

exception
  when others then
    return jsonb_build_object('ok', false, 'error', 'db', 'detail', sqlerrm);
end;
$$;

revoke all on function private.delivery_create_order(
  uuid, uuid, text, text, text, text, numeric, numeric, jsonb,
  delivery_payment_type, text, int, text
) from public, anon, authenticated;
grant execute on function private.delivery_create_order(
  uuid, uuid, text, text, text, text, numeric, numeric, jsonb,
  delivery_payment_type, text, int, text
) to anon, authenticated;

-- ------------------------------------------------------------
-- 5. delivery_track + tempo de preparo (A1) e cupom (A2)
--    Passa a devolver prep_time_min (delivery_settings) e o desconto/cupom
--    do pedido. Join com delivery_settings para o tempo estimado.
-- ------------------------------------------------------------
create or replace function private.delivery_track(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order record;
  v_prep int;
begin
  select o.*, z.name as zone_name, z.fee_cents as zone_fee
    into v_order
    from public.delivery_orders o
    left join public.delivery_zones z on z.id = o.zone_id
   where o.tracking_token = p_token;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select s.prep_time_min into v_prep
    from public.delivery_settings s
   where s.restaurant_id = v_order.restaurant_id;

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
    'discount_cents', v_order.discount_cents,
    'coupon_code', v_order.coupon_code,
    'total_cents', v_order.total_cents,
    'change_for_cents', v_order.change_for_cents,
    'prep_time_min', coalesce(v_prep, 30),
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
