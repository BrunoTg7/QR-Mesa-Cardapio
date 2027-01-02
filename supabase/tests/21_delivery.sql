-- 21_delivery.sql - delivery próprio (Fase 3; migrações 31_delivery.sql e
-- 32_tv_delivery.sql).
--
-- O que valida:
--   1-4.   enums criados
--   5-7.   delivery_zones RLS (dono/gerente criam; cozinha bloqueada)
--   8-10.  delivery_settings RLS (dono/gerente escrevem; caixa bloqueado; cozinha lê)
--   11-13. leitura: membro vê os pedidos; anon vê zonas e NÃO tem select de pedidos
--   14-18. RPC delivery_track (anon) + itens do snapshot
--   19-35. RPC delivery_update_status (transições, pagamento pendente, timestamps)
--   36-40. RPC delivery_pause (dono/gerente; cozinha bloqueada)
--   41-60. RPC delivery_create_order (anon): preço do servidor, itens gravados,
--           taxa da zona, zona obrigatória, retirada desabilitada, rate limit
--   61-62. itens: RLS por loja
--   63-67. RPC tv_delivery_orders (token da TV)
--   68-71. isolamento entre lojas
--
-- Seed como superusuário; impersonação via set local role + jwt claims.
begin;
create extension if not exists pgtap;

select plan(84);

-- ---------------------------------------------------------------
-- Seed (superusuário)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d2100000-0000-4000-8000-000000000001', 'donop21@teste.local'),
  ('d2100000-0000-4000-8000-000000000002', 'gerentep21@teste.local'),
  ('d2100000-0000-4000-8000-000000000003', 'cozinhap21@teste.local'),
  ('d2100000-0000-4000-8000-000000000004', 'caixap21@teste.local'),
  ('d2100000-0000-4000-8000-000000000005', 'donob21@teste.local');

insert into public.restaurants (id, owner_id, name, slug, plan) values
  ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2100000-0000-4000-8000-000000000001',
   'Loja P 21', 'teste-delivery-21-p', 'profissional'),
  ('b2100000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd2100000-0000-4000-8000-000000000005',
   'Loja B 21', 'teste-delivery-21-b', 'basico');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2100000-0000-4000-8000-000000000001', 'dono'),
  ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2100000-0000-4000-8000-000000000002', 'gerente'),
  ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2100000-0000-4000-8000-000000000003', 'cozinha'),
  ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2100000-0000-4000-8000-000000000004', 'caixa'),
  ('b2100000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd2100000-0000-4000-8000-000000000005', 'dono');

insert into public.categories (id, restaurant_id, name) values
  ('ca210000-0000-4000-8000-00000000000a', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Lanches'),
  ('cb210000-0000-4000-8000-00000000000b', 'b2100000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'Lanches');

insert into public.products (id, restaurant_id, category_id, name, price, available, stock_qty) values
  ('9a210000-0000-4000-8000-00000000000a', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca210000-0000-4000-8000-00000000000a', 'X-Burger', 29.90, true, 100),
  ('9a210000-0000-4000-8000-00000000000b', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca210000-0000-4000-8000-00000000000a', 'X-Bacon', 34.90, true, 50),
  ('9b210000-0000-4000-8000-00000000000b', 'b2100000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   'cb210000-0000-4000-8000-00000000000b', 'X-Salada', 27.90, true, 80);

insert into public.product_extras (id, restaurant_id, name, price, available) values
  ('e2100000-0000-4000-8000-000000000001', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Queijo extra', 4.00, true),
  ('e2100000-0000-4000-8000-000000000002', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Bacon extra', 6.00, true);

insert into public.product_extra_links (restaurant_id, product_id, extra_id) values
  ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '9a210000-0000-4000-8000-00000000000a', 'e2100000-0000-4000-8000-000000000001'),
  ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '9a210000-0000-4000-8000-00000000000a', 'e2100000-0000-4000-8000-000000000002'),
  ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '9a210000-0000-4000-8000-00000000000b', 'e2100000-0000-4000-8000-000000000002');

-- Zonas + Settings + Pedidos via DO block (captura IDs gerados)
do $$
declare
  v_zona_centro uuid;
  v_zona_sul uuid;
begin
  insert into public.delivery_zones (restaurant_id, name, fee_cents, min_order_cents, polygon, active)
  values ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Centro', 500, 2000,
          '{"type":"Polygon","coordinates":[[[-40,-20],[-40,-19],[-39,-19],[-39,-20],[-40,-20]]]}'::jsonb, true)
  returning id into v_zona_centro;

  insert into public.delivery_zones (restaurant_id, name, fee_cents, min_order_cents, polygon, active)
  values ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Zona Sul', 800, 3000,
          '{"type":"Polygon","coordinates":[[[-39,-20],[-39,-19],[-38,-19],[-38,-20],[-39,-20]]]}'::jsonb, true)
  returning id into v_zona_sul;

  insert into public.delivery_settings (restaurant_id, enabled, takeout_enabled, min_order_cents, prep_time_min, hours)
  values ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', true, true, 1500, 25,
          '[{"days":[1,2,3,4,5],"from":"18:00","to":"23:00"},{"days":[6,0],"from":"11:00","to":"23:00"}]'::jsonb);

  insert into public.delivery_orders (id, restaurant_id, zone_id, delivery_type, customer_name, customer_phone, address, lat, lng, status, payment_type, payment_status, subtotal_cents, delivery_fee_cents, total_cents, change_for_cents, tracking_token, created_at) values
    ('0a210000-0000-4000-8000-000000000001', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', v_zona_centro, 'delivery',
     'Cliente Online', '81999990007', 'Rua B, 456', -20.5, -40.1,
     'received', 'online', 'pending', 5980, 500, 6480, null,
     '0b210000-0000-4000-8000-000000000001', now()),
    ('0a210000-0000-4000-8000-000000000002', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', v_zona_centro, 'delivery',
     'Cash Entrega', '81999990008', 'Rua C, 789', -20.5, -40.1,
     'confirmed', 'cash', 'paid', 2990, 500, 3490, 10000,
     '0b210000-0000-4000-8000-000000000002', now()),
    ('0a210000-0000-4000-8000-000000000003', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', null, 'takeout',
     'Cliente Retirada', '81999990001', null, null, null,
     'confirmed', 'cash', 'paid', 2990, 0, 2990, 5000,
     '0b210000-0000-4000-8000-000000000003', now()),
    ('0a210000-0000-4000-8000-000000000004', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', v_zona_centro, 'delivery',
     'Preparando', '81999990003', 'Rua A, 123', -20.5, -40.1,
     'preparing', 'online', 'paid', 3490, 500, 3990, null,
     '0b210000-0000-4000-8000-000000000004', now()),
    ('0a210000-0000-4000-8000-000000000005', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', v_zona_centro, 'delivery',
     'Pronto', '81999990004', 'Rua D, 555', -20.5, -40.1,
     'ready', 'online', 'paid', 5980, 500, 6480, null,
     '0b210000-0000-4000-8000-000000000005', now()),
    ('0a210000-0000-4000-8000-000000000006', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', v_zona_centro, 'delivery',
     'Entregue', '81999990005', 'Rua E, 999', -20.5, -40.1,
     'delivered', 'online', 'paid', 2990, 500, 3490, null,
     '0b210000-0000-4000-8000-000000000006', now()),
    ('0a210000-0000-4000-8000-000000000007', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', v_zona_centro, 'delivery',
     'Cancelado', '81999990006', 'Rua F, 111', -20.5, -40.1,
     'cancelled', 'cash', 'paid', 2990, 500, 3490, null,
     '0b210000-0000-4000-8000-000000000007', now()),
    ('0a210000-0000-4000-8000-000000000008', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', v_zona_centro, 'delivery',
     'Para Cancelar', '81999990009', 'Rua G, 222', -20.5, -40.1,
     'confirmed', 'cash', 'paid', 2990, 500, 3490, null,
     '0b210000-0000-4000-8000-000000000008', now()),
    ('0a210000-0000-4000-8000-000000000009', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', v_zona_centro, 'delivery',
     'Pago Online', '81999990011', 'Rua H, 333', -20.5, -40.1,
     'received', 'online', 'paid', 2990, 500, 3490, null,
     '0b210000-0000-4000-8000-000000000009', now());

  -- Item de exemplo para o pedido 1 (tracking mostra o snapshot)
  insert into public.delivery_order_items (delivery_order_id, product_id, name, unit_price, quantity, note, extras, position)
  values ('0a210000-0000-4000-8000-000000000001', '9a210000-0000-4000-8000-00000000000a',
          'X-Burger', 29.90, 2, '', '[]'::jsonb, 0);
end $$;

-- ---------------------------------------------------------------
-- 1-4. Enums existem
-- ---------------------------------------------------------------
select ok(
  exists(select 1 from pg_type where typname = 'delivery_status' and typtype = 'e'),
  'enum delivery_status existe'
);
select ok(
  exists(select 1 from pg_type where typname = 'delivery_payment_type' and typtype = 'e'),
  'enum delivery_payment_type existe'
);
select ok(
  exists(select 1 from pg_type where typname = 'delivery_payment_status' and typtype = 'e'),
  'enum delivery_payment_status existe'
);
select ok(
  exists(select 1 from pg_type where typname = 'delivery_order_type' and typtype = 'e'),
  'enum delivery_order_type existe'
);

-- ---------------------------------------------------------------
-- 5-7. delivery_zones RLS
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000001","role":"authenticated"}';

select lives_ok(
  $q$insert into public.delivery_zones (restaurant_id, name, fee_cents, min_order_cents, polygon)
       values ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Norte', 600, 2500,
               '{"type":"Polygon","coordinates":[[[-38,-20],[-38,-19],[-37,-19],[-37,-20],[-38,-20]]]}'::jsonb)$q$,
  'dono cria zona de entrega'
);

set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok(
  $q$insert into public.delivery_zones (restaurant_id, name, fee_cents, min_order_cents, polygon)
       values ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Leste', 700, 2800,
               '{"type":"Polygon","coordinates":[[[-37,-20],[-37,-19],[-36,-19],[-36,-20],[-37,-20]]]}'::jsonb)$q$,
  'gerente cria zona de entrega'
);

set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok(
  $q$insert into public.delivery_zones (restaurant_id, name, fee_cents, min_order_cents, polygon)
       values ('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Invalida', 100, 0,
               '{"type":"Polygon","coordinates":[[[-36,-20],[-36,-19],[-35,-19],[-35,-20],[-36,-20]]]}'::jsonb)$q$,
  '42501', null, 'cozinha não cria zona'
);

-- ---------------------------------------------------------------
-- 8-10. delivery_settings RLS
-- ---------------------------------------------------------------
set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok(
  $q$update public.delivery_settings set enabled = true, prep_time_min = 30
       where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$q$,
  'dono atualiza settings de delivery'
);

set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000003","role":"authenticated"}';
select is(
  (select count(*) from public.delivery_settings where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  1::bigint, 'cozinha lê settings de delivery'
);

set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000004","role":"authenticated"}';
with u as (
  update public.delivery_settings set enabled = false where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' returning 1
)
select is((select count(*) from u), 0::bigint, 'caixa não atualiza settings (0 linhas)');

-- ---------------------------------------------------------------
-- 11-13. Leitura: membro vê os pedidos; anon não
-- ---------------------------------------------------------------
set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(
  (select count(*) from public.delivery_orders where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  9::bigint, 'dono vê 9 pedidos da própria loja'
);

reset role;
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (select count(*) from public.delivery_zones where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and active),
  4::bigint, 'anon lê as zonas ativas (escolha da zona)'
);

select throws_ok(
  $q$select count(*) from public.delivery_orders where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$q$,
  '42501', null, 'anon não tem select direto em delivery_orders'
);

-- ---------------------------------------------------------------
-- 14-18. RPC delivery_track (anon)
-- ---------------------------------------------------------------
select is(
  (private.delivery_track('0b210000-0000-4000-8000-000000000001') ->> 'ok'),
  'true', 'tracking por token existente funciona'
);

select is(
  (private.delivery_track('00000000-0000-0000-0000-000000000000') ->> 'error'),
  'not_found', 'token inexistente → not_found'
);

select is(
  (private.delivery_track('0b210000-0000-4000-8000-000000000001') ->> 'customer_name'),
  'Cliente Online', 'tracking retorna customer_name'
);

select is(
  (private.delivery_track('0b210000-0000-4000-8000-000000000001') ->> 'total_cents'),
  '6480', 'tracking retorna total_cents (2x 29.90 + taxa 500 = 6480)'
);

select is(
  (private.delivery_track('0b210000-0000-4000-8000-000000000001') -> 'items' -> 0 ->> 'name'),
  'X-Burger', 'tracking devolve o item com o nome do catálogo'
);

-- ---------------------------------------------------------------
-- 19-35. RPC delivery_update_status (membro)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000001', 'confirmed') ->> 'error'),
  'payment_pending', 'received online sem pagamento → bloqueado'
);

select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000009', 'confirmed') ->> 'ok'),
  'true', 'received online já pago → confirmed (dono)'
);

select is(
  (select status from public.delivery_orders where id = '0a210000-0000-4000-8000-000000000009'),
  'confirmed', 'status atualizado para confirmed'
);
select is(
  (select confirmed_at is not null from public.delivery_orders where id = '0a210000-0000-4000-8000-000000000009'),
  true, 'confirmed_at preenchido'
);

select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000009', 'preparing') ->> 'ok'),
  'true', 'confirmed → preparing'
);

select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000009', 'ready') ->> 'ok'),
  'true', 'preparing → ready'
);

select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000009', 'dispatched') ->> 'ok'),
  'true', 'ready → dispatched'
);

select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000009', 'delivered') ->> 'ok'),
  'true', 'dispatched → delivered'
);
select is(
  (select delivered_at is not null from public.delivery_orders where id = '0a210000-0000-4000-8000-000000000009'),
  true, 'delivered_at preenchido'
);

select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000009', 'preparing') ->> 'error'),
  'invalid_transition', 'delivered → preparing bloqueado'
);

select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000008', 'cancelled') ->> 'ok'),
  'true', 'confirmed → cancelled permitido'
);
select is(
  (select cancelled_at is not null from public.delivery_orders where id = '0a210000-0000-4000-8000-000000000008'),
  true, 'cancelled_at preenchido'
);

-- Dinheiro na entrega vira pago quando o pedido é entregue
select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000002', 'preparing') ->> 'ok'),
  'true', 'cash confirmado → preparing'
);
select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000002', 'ready') ->> 'ok'),
  'true', 'cash preparing → ready'
);
select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000002', 'dispatched') ->> 'ok'),
  'true', 'cash ready → dispatched'
);
select is(
  (private.delivery_update_status('0a210000-0000-4000-8000-000000000002', 'delivered') ->> 'ok'),
  'true', 'cash dispatched → delivered'
);
select is(
  (select payment_status from public.delivery_orders where id = '0a210000-0000-4000-8000-000000000002'),
  'paid', 'dinheiro na entrega entra pago quando é entregue'
);

-- ---------------------------------------------------------------
-- 36-40. RPC delivery_pause (dono/gerente)
-- ---------------------------------------------------------------
select is(
  (private.delivery_pause('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', now() + interval '1 hour') ->> 'ok'),
  'true', 'dono pausa delivery'
);

select is(
  (select pause_until is not null from public.delivery_settings where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  true, 'pause_until gravado'
);

set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(
  (private.delivery_pause('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', null) ->> 'ok'),
  'true', 'gerente retoma delivery'
);

select is(
  (select pause_until is null from public.delivery_settings where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  true, 'pause_until limpo ao retomar'
);

set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000003","role":"authenticated"}';
select is(
  (private.delivery_pause('a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', now() + interval '1 hour') ->> 'error'),
  'forbidden', 'cozinha não pausa delivery'
);

-- ---------------------------------------------------------------
-- 41-60. RPC delivery_create_order (anon) - preço do servidor
-- ---------------------------------------------------------------
-- Retirada desligada → o pedido é recusado
set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok(
  $q$update public.delivery_settings set takeout_enabled = false
       where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$q$,
  'dono desliga a retirada'
);

reset role;
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.delivery_create_order(
     'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', null,
     'Retirada', '81999990013', '', null, null, null,
     '[{"product_id":"9a210000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'cash', 'takeout', null
   ) ->> 'error'),
  'takeout_disabled', 'retirada desligada é recusada'
);

set local role authenticated;
set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok(
  $q$update public.delivery_settings set takeout_enabled = true
       where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$q$,
  'dono religa a retirada'
);

reset role;
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

-- O cliente manda nome/preço falsos: quem vale é o catálogo do servidor.
-- 2 x 29.90 + 2 x 4.00 (adicional) = 67.80 → 6780 + 500 de taxa = 7280
select is(
  (private.delivery_create_order(
     'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Cliente Novo', '81999990010', 'cliente@teste.local', 'Rua Z, 1', null, null,
     '[{"product_id":"9a210000-0000-4000-8000-00000000000a","quantity":2,"name":"PRECO FALSO","unit_price":1.00,
       "extras":[{"extra_id":"e2100000-0000-4000-8000-000000000001","name":"FALSO","price":0}],
       "note":"sem cebola"}]'::jsonb,
     'online', 'delivery', null
   ) ->> 'ok'),
  'true', 'create_order cria pedido pelo link público'
);

-- Verificação dos valores gravados (superusuário: o anon não tem select)
reset role;

select is(
  (select count(*) from public.delivery_orders where customer_phone = '81999990010'),
  1::bigint, 'pedido gravado no banco'
);

select is(
  (select total_cents from public.delivery_orders where customer_phone = '81999990010'),
  7280, 'total do servidor (2x29.90 + 2x4.00 + taxa 500 = 7280)'
);

select is(
  (select subtotal_cents from public.delivery_orders where customer_phone = '81999990010'),
  6780, 'subtotal do servidor ignora o preço enviado pelo cliente'
);

select is(
  (select delivery_fee_cents from public.delivery_orders where customer_phone = '81999990010'),
  500, 'taxa da zona aplicada pelo servidor'
);

select is(
  (select name from public.delivery_order_items i
    where i.delivery_order_id = (select id from public.delivery_orders where customer_phone = '81999990010')),
  'X-Burger', 'item gravado com o nome do catálogo'
);

select is(
  (select unit_price from public.delivery_order_items i
    where i.delivery_order_id = (select id from public.delivery_orders where customer_phone = '81999990010')),
  29.90::numeric, 'preço do item vem do catálogo'
);

select is(
  (select note from public.delivery_order_items i
    where i.delivery_order_id = (select id from public.delivery_orders where customer_phone = '81999990010')),
  'sem cebola', 'observação do item gravada'
);

select is(
  (select extras -> 0 ->> 'name' from public.delivery_order_items i
    where i.delivery_order_id = (select id from public.delivery_orders where customer_phone = '81999990010')),
  'Queijo extra', 'adicional gravado com o nome do catálogo'
);

select is(
  (select extras -> 0 ->> 'price' from public.delivery_order_items i
    where i.delivery_order_id = (select id from public.delivery_orders where customer_phone = '81999990010')),
  '4.00', 'adicional gravado com o preço do catálogo'
);

select is(
  (select status from public.delivery_orders where customer_phone = '81999990010'),
  'received', 'pagamento online nasce aguardando pagamento'
);

select is(
  (select payment_status from public.delivery_orders where customer_phone = '81999990010'),
  'pending', 'pagamento online nasce pendente'
);

-- Entrega sem zona → recusa (não há taxa sem zona)
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.delivery_create_order(
     'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', null,
     'Sem Zona', '81999990012', '', 'Rua Z, 2', null, null,
     '[{"product_id":"9a210000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'cash', 'delivery', null
   ) ->> 'error'),
  'zone_required', 'delivery sem zona é recusado'
);

-- Rate limit: 3 pedidos/telefone/hora
select is(
  (private.delivery_create_order(
     'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Rate 1', '81999990020', '', 'Rua Z, 3', null, null,
     '[{"product_id":"9a210000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'cash', 'delivery', null
   ) ->> 'ok'),
  'true', 'rate limit: 1º pedido aceito'
);
select is(
  (private.delivery_create_order(
     'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Rate 2', '81999990020', '', 'Rua Z, 4', null, null,
     '[{"product_id":"9a210000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'cash', 'delivery', null
   ) ->> 'ok'),
  'true', 'rate limit: 2º pedido aceito'
);
select is(
  (private.delivery_create_order(
     'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Rate 3', '81999990020', '', 'Rua Z, 5', null, null,
     '[{"product_id":"9a210000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'cash', 'delivery', null
   ) ->> 'ok'),
  'true', 'rate limit: 3º pedido aceito'
);
select is(
  (private.delivery_create_order(
     'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Rate 4', '81999990020', '', 'Rua Z, 6', null, null,
     '[{"product_id":"9a210000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'cash', 'delivery', null
   ) ->> 'error'),
  'rate_limited', 'rate limit: 4º pedido na hora é recusado'
);

-- ---------------------------------------------------------------
-- 61-62. Itens: RLS por loja
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(
  (select count(*) from public.delivery_order_items),
  5::bigint, 'membro lê os itens dos pedidos da própria loja'
);

set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000005","role":"authenticated"}';
select is(
  (select count(*) from public.delivery_order_items),
  0::bigint, 'loja B não lê os itens da loja A'
);

-- ---------------------------------------------------------------
-- 63-67. RPC tv_delivery_orders (token da TV)
-- ---------------------------------------------------------------
reset role;
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.tv_delivery_orders('token-invalido') ->> 'error'),
  'invalid_token', 'tv_delivery_orders com token inválido → invalid_token'
);

-- Update as superuser (reset role) since anon doesn't have UPDATE on restaurants
reset role;
update public.restaurants set tv_token = 'tvtokenvalido21aaaaaaaaaaaaaaaaaaaaaaaa' where id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.tv_delivery_orders('tvtokenvalido21aaaaaaaaaaaaaaaaaaaaaaaa') ->> 'ok'),
  'true', 'tv_delivery_orders responde com o token da loja'
);

select is(
  (select count(*) from jsonb_array_elements(private.tv_delivery_orders('tvtokenvalido21aaaaaaaaaaaaaaaaaaaaaaaa') -> 'orders')
    where value ->> 'order_id' = '0a210000-0000-4000-8000-000000000003'),
  1::bigint, 'TV traz o pedido de retirada confirmado'
);

select is(
  (select count(*) from jsonb_array_elements(private.tv_delivery_orders('tvtokenvalido21aaaaaaaaaaaaaaaaaaaaaaaa') -> 'orders')
    where value ->> 'order_id' = '0a210000-0000-4000-8000-000000000001'),
  0::bigint, 'TV não traz o pedido online sem pagamento'
);

select is(
  (select count(*) from jsonb_array_elements(private.tv_delivery_orders('tvtokenvalido21aaaaaaaaaaaaaaaaaaaaaaaa') -> 'orders')
    where value ->> 'order_id' = '0a210000-0000-4000-8000-000000000008'),
  0::bigint, 'TV não traz pedido cancelado'
);

-- ---------------------------------------------------------------
-- 68-71. Isolamento entre lojas
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000005","role":"authenticated"}';

select is(
  (select count(*) from public.delivery_orders where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint, 'loja B não vê pedidos da loja A'
);

select is(
  (select count(*) from public.delivery_zones where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint, 'loja B não vê zones da loja A'
);

select is(
  (select count(*) from public.delivery_settings where restaurant_id = 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint, 'loja B não vê settings da loja A'
);

reset role;
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select is(
  (private.delivery_track('0b210000-0000-4000-8000-000000000001') ->> 'ok'),
  'true', 'anon tracking funciona cross-loja pelo token'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 72-84. RPC delivery_confirm_payment (só o webhook do MP)
-- ---------------------------------------------------------------
-- O front NUNCA marca o pedido como pago: a confirmação do gateway é
-- validada no servidor (service_role) e é idempotente.
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select throws_ok(
  $$select private.delivery_confirm_payment('0a210000-0000-4000-8000-000000000001', 'mp-x', 6480)$$,
  '42501',
  null,
  'anon não confirma pagamento'
);

set local role authenticated;
set local request.jwt.claims to '{"sub":"d2100000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$select private.delivery_confirm_payment('0a210000-0000-4000-8000-000000000001', 'mp-x', 6480)$$,
  '42501',
  null,
  'membro da loja não confirma pagamento (quem confirma é o gateway)'
);

reset role;

-- Pedido cancelado (seed do superusuário - service_role não insere).
insert into public.delivery_orders (
  id, restaurant_id, delivery_type, customer_name, customer_phone, address,
  status, payment_type, payment_status, subtotal_cents, delivery_fee_cents, total_cents, tracking_token
) values (
  '0a210000-0000-4000-8000-00000000000c', 'a2100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'delivery',
  'Cancelado Online', '81999990012', 'Rua I, 111',
  'cancelled', 'online', 'pending', 2990, 500, 3490, '0b210000-0000-4000-8000-00000000000c'
);

set local role service_role;
set local request.jwt.claims to '{"role":"service_role"}';

-- Valor pago diferente do total → recusa e o pedido continua pendente.
select is(
  (private.delivery_confirm_payment('0a210000-0000-4000-8000-000000000001', 'mp-pay-1', 1000) ->> 'error'),
  'amount_mismatch', 'valor pago diferente do total → amount_mismatch'
);

select is(
  (select payment_status::text from public.delivery_orders where id = '0a210000-0000-4000-8000-000000000001'),
  'pending', 'pedido com valor divergente continua pendente'
);

-- Confirmação normal: pago + confirmado (aí entra na fila da cozinha).
select is(
  (private.delivery_confirm_payment('0a210000-0000-4000-8000-000000000001', 'mp-pay-1', 6480) ->> 'ok'),
  'true', 'webhook confirma o pagamento online'
);

select is(
  (select status::text from public.delivery_orders where id = '0a210000-0000-4000-8000-000000000001'),
  'confirmed', 'pedido pago vai para confirmed (entra na fila)'
);

select is(
  (select payment_status::text from public.delivery_orders where id = '0a210000-0000-4000-8000-000000000001'),
  'paid', 'pedido pago fica com payment_status paid'
);

select ok(
  (select paid_at is not null from public.delivery_orders where id = '0a210000-0000-4000-8000-000000000001'),
  'pedido pago grava paid_at'
);

select is(
  (select mp_payment_id from public.delivery_orders where id = '0a210000-0000-4000-8000-000000000001'),
  'mp-pay-1', 'pedido pago grava o id do pagamento do MP'
);

-- Evento repetido do MP: no-op, não muda nada.
select is(
  (private.delivery_confirm_payment('0a210000-0000-4000-8000-000000000001', 'mp-pay-1', 6480) ->> 'already_paid'),
  'true', 'evento repetido do MP é no-op (idempotente)'
);

-- Pedido de dinheiro não passa por aqui.
select is(
  (private.delivery_confirm_payment('0a210000-0000-4000-8000-000000000002', 'mp-pay-2', 3490) ->> 'error'),
  'not_online', 'pedido de dinheiro não é confirmado pelo webhook'
);

-- Pedido cancelado não é confirmado.
select is(
  (private.delivery_confirm_payment('0a210000-0000-4000-8000-00000000000c', 'mp-pay-3', 3490) ->> 'error'),
  'cancelled', 'pedido cancelado não é confirmado'
);

-- Pedido inexistente.
select is(
  (private.delivery_confirm_payment('0a210000-0000-4000-8000-0000000000ff', 'mp-pay-4', 100) ->> 'error'),
  'not_found', 'pedido inexistente → not_found'
);

reset role;
set local request.jwt.claims to '';

select finish();
