-- ============================================================
-- QR Mesa Cardápio - 45_salao_entregadores_insumos.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE:
--   1. Operação de salão:
--      - `restaurants.service_fee_pct` (taxa de serviço padrão, ex.: 10%)
--      - `restaurants.couvert_amount` (couvert artístico por pessoa/mesa)
--      - RPC `public.transfer_table_orders(p_source_table_id, p_target_table_id, p_merge)`
--        para transferir ou juntar pedidos e conta aberta de uma mesa para outra.
--   2. Delivery avançado:
--      - `public.delivery_drivers` (cadastro de motoboys/entregadores)
--      - `delivery_orders.driver_id` e `delivery_orders.driver_fee_cents`
--   3. Estoque por ficha técnica / insumos:
--      - `public.ingredients` (insumos com unidade, estoque atual, mínimo e custo)
--      - `public.product_recipes` (quantidade de cada insumo por unidade de produto)
--      - Gatilhos automáticos de baixa no INSERT de `order_items` e estorno no
--        cancelamento de `orders` (idempotente via `orders.ingredients_restored_at`).
-- ============================================================

-- ------------------------------------------------------------
-- 1. SALÃO - Taxa de serviço (10%), couvert e transferir/juntar mesas
-- ------------------------------------------------------------
alter table public.restaurants
  add column if not exists service_fee_pct numeric(5,2) not null default 0
  check (service_fee_pct >= 0 and service_fee_pct <= 30);

alter table public.restaurants
  add column if not exists couvert_amount numeric(10,2) not null default 0
  check (couvert_amount >= 0);

create or replace function public.transfer_table_orders(
  p_source_table_id uuid,
  p_target_table_id uuid,
  p_merge boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_src_rest uuid;
  v_dst_rest uuid;
  v_dst_active boolean;
  v_moved_orders integer := 0;
  v_src_bill_id uuid;
  v_dst_bill_id uuid;
begin
  if p_source_table_id is null or p_target_table_id is null
     or p_source_table_id = p_target_table_id then
    return jsonb_build_object('ok', false, 'error', 'invalid_tables');
  end if;

  select restaurant_id into v_src_rest
    from public.restaurant_tables
   where id = p_source_table_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'source_not_found');
  end if;

  select restaurant_id, active into v_dst_rest, v_dst_active
    from public.restaurant_tables
   where id = p_target_table_id;
  if not found or v_dst_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'target_unavailable');
  end if;

  if v_src_rest <> v_dst_rest then
    return jsonb_build_object('ok', false, 'error', 'cross_tenant');
  end if;

  if not private.is_member(v_src_rest, array['dono', 'gerente', 'caixa']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  -- Move pedidos abertos (received/preparing/ready/confirmed) da origem para o destino.
  update public.orders
     set table_id = p_target_table_id
   where table_id = p_source_table_id
     and status in ('received', 'preparing', 'ready', 'confirmed');
  get diagnostics v_moved_orders = row_count;

  -- Conta aberta: transfere ou mescla na conta aberta do destino.
  select id into v_src_bill_id
    from public.bills
   where table_id = p_source_table_id
     and status = 'aberta'
   order by created_at desc
   limit 1;

  if v_src_bill_id is not null then
    select id into v_dst_bill_id
      from public.bills
     where table_id = p_target_table_id
       and status = 'aberta'
     order by created_at desc
     limit 1;

    if v_dst_bill_id is not null and p_merge then
      update public.bill_orders
         set bill_id = v_dst_bill_id
       where bill_id = v_src_bill_id;
      update public.payment_transactions
         set bill_id = v_dst_bill_id,
             table_id = p_target_table_id
       where bill_id = v_src_bill_id;
      update public.bills dst
         set subtotal = coalesce(dst.subtotal, 0) + coalesce(src.subtotal, 0),
             total = coalesce(dst.total, 0) + coalesce(src.total, 0),
             paid_amount = coalesce(dst.paid_amount, 0) + coalesce(src.paid_amount, 0)
        from public.bills src
       where dst.id = v_dst_bill_id
         and src.id = v_src_bill_id;
      update public.bills
         set status = 'cancelled'
       where id = v_src_bill_id;
    elsif v_dst_bill_id is null then
      update public.bills
         set table_id = p_target_table_id
       where id = v_src_bill_id;
      update public.payment_transactions
         set table_id = p_target_table_id
       where bill_id = v_src_bill_id;
    end if;
  end if;

  -- Marca origem como livre (sessão encerrada) e destino como ocupado.
  update public.restaurant_tables
     set session_active = false,
         session_opened_by = null,
         session_opened_at = null,
         session_expires_at = null
   where id = p_source_table_id;

  delete from public.table_pins
   where table_id = p_source_table_id;

  update public.restaurant_tables
     set session_active = true,
         session_opened_at = coalesce(session_opened_at, now())
   where id = p_target_table_id;

  return jsonb_build_object(
    'ok', true,
    'moved_orders', v_moved_orders,
    'merged', (v_src_bill_id is not null and v_dst_bill_id is not null and p_merge)
  );
end;
$$;

revoke all on function public.transfer_table_orders(uuid, uuid, boolean) from public, anon;
grant execute on function public.transfer_table_orders(uuid, uuid, boolean) to authenticated;

-- ------------------------------------------------------------
-- 2. DELIVERY - Cadastro de motoboys / entregadores
-- ------------------------------------------------------------
create table if not exists public.delivery_drivers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  phone text not null default '',
  vehicle text not null default 'Moto',
  fee_per_delivery_cents integer not null default 0 check (fee_per_delivery_cents >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_delivery_drivers_restaurant
  on public.delivery_drivers (restaurant_id);

alter table public.delivery_drivers enable row level security;

drop policy if exists delivery_drivers_select on public.delivery_drivers;
create policy delivery_drivers_select on public.delivery_drivers
  for select to authenticated
  using (private.is_member(delivery_drivers.restaurant_id));

drop policy if exists delivery_drivers_manage on public.delivery_drivers;
create policy delivery_drivers_manage on public.delivery_drivers
  for all to authenticated
  using (private.is_member(delivery_drivers.restaurant_id, array['dono', 'gerente', 'caixa']))
  with check (private.is_member(delivery_drivers.restaurant_id, array['dono', 'gerente', 'caixa']));

grant select, insert, update, delete on public.delivery_drivers to authenticated;

alter table public.delivery_orders
  add column if not exists driver_id uuid references public.delivery_drivers (id) on delete set null;

alter table public.delivery_orders
  add column if not exists driver_fee_cents integer not null default 0
  check (driver_fee_cents >= 0);

-- ------------------------------------------------------------
-- 3. ESTOQUE POR FICHA TÉCNICA / INSUMOS
-- ------------------------------------------------------------
create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  unit text not null default 'un' check (unit in ('un', 'g', 'kg', 'ml', 'l')),
  stock_qty numeric(12,3) not null default 0,
  min_stock numeric(12,3) not null default 0 check (min_stock >= 0),
  cost_per_unit numeric(12,4) not null default 0 check (cost_per_unit >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_ingredients_restaurant
  on public.ingredients (restaurant_id);

alter table public.ingredients enable row level security;

drop policy if exists ingredients_select on public.ingredients;
create policy ingredients_select on public.ingredients
  for select to authenticated
  using (private.is_member(ingredients.restaurant_id));

drop policy if exists ingredients_manage on public.ingredients;
create policy ingredients_manage on public.ingredients
  for all to authenticated
  using (private.is_member(ingredients.restaurant_id, array['dono', 'gerente']))
  with check (private.is_member(ingredients.restaurant_id, array['dono', 'gerente']));

grant select, insert, update, delete on public.ingredients to authenticated;

create table if not exists public.product_recipes (
  product_id uuid not null references public.products (id) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  qty_per_unit numeric(12,3) not null check (qty_per_unit > 0),
  primary key (product_id, ingredient_id)
);

create index if not exists idx_product_recipes_restaurant
  on public.product_recipes (restaurant_id, product_id);

alter table public.product_recipes enable row level security;

drop policy if exists product_recipes_select on public.product_recipes;
create policy product_recipes_select on public.product_recipes
  for select to authenticated
  using (private.is_member(product_recipes.restaurant_id));

drop policy if exists product_recipes_manage on public.product_recipes;
create policy product_recipes_manage on public.product_recipes
  for all to authenticated
  using (private.is_member(product_recipes.restaurant_id, array['dono', 'gerente']))
  with check (private.is_member(product_recipes.restaurant_id, array['dono', 'gerente']));

grant select, insert, update, delete on public.product_recipes to authenticated;

-- Baixa automática de insumos ao inserir item no pedido
create or replace function private.decrement_ingredients_on_order_item()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.product_id is null then
    return new;
  end if;

  update public.ingredients i
     set stock_qty = greatest(0, i.stock_qty - (r.qty_per_unit * new.quantity))
    from public.product_recipes r
   where r.product_id = new.product_id
     and r.ingredient_id = i.id;

  return new;
end;
$$;

drop trigger if exists trg_decrement_ingredients on public.order_items;
create trigger trg_decrement_ingredients
after insert on public.order_items
for each row execute function private.decrement_ingredients_on_order_item();

revoke all on function private.decrement_ingredients_on_order_item() from public, anon, authenticated;
grant execute on function private.decrement_ingredients_on_order_item() to authenticated, service_role;

-- Estorno de insumos ao cancelar pedido (uma única vez)
alter table public.orders
  add column if not exists ingredients_restored_at timestamptz;

create or replace function private.restore_ingredients_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from 'cancelled'
     or old.status = 'cancelled'
     or new.ingredients_restored_at is not null then
    return new;
  end if;

  update public.ingredients i
     set stock_qty = i.stock_qty + restored.qty
    from (
      select r.ingredient_id, sum(r.qty_per_unit * oi.quantity) as qty
        from public.order_items oi
        join public.product_recipes r on r.product_id = oi.product_id
       where oi.order_id = new.id
         and oi.product_id is not null
       group by r.ingredient_id
    ) restored
   where i.id = restored.ingredient_id;

  new.ingredients_restored_at := now();
  return new;
end;
$$;

drop trigger if exists trg_restore_ingredients_on_cancel on public.orders;
create trigger trg_restore_ingredients_on_cancel
before update of status on public.orders
for each row execute function private.restore_ingredients_on_cancel();

revoke all on function private.restore_ingredients_on_cancel() from public, anon, authenticated;
grant execute on function private.restore_ingredients_on_cancel() to authenticated, service_role;

-- Fim do 45_salao_entregadores_insumos.sql.
