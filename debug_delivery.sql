-- Teste direto da RPC delivery_create_order
begin;

-- Seed mínimo
insert into auth.users (id, email) values
  ('d9900000-0000-4000-8000-000000000001', 'debug@teste.local');
insert into public.restaurants (id, owner_id, name, slug, plan) values
  ('a9900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd9900000-0000-4000-8000-000000000001', 'Debug', 'debug', 'profissional');
insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a9900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd9900000-0000-4000-8000-000000000001', 'dono');

insert into public.categories (id, restaurant_id, name) values
  ('ca990000-0000-4000-8000-00000000000a', 'a9900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Teste');
insert into public.products (id, restaurant_id, category_id, name, price, available, stock_qty) values
  ('9a990000-0000-4000-8000-00000000000a', 'a9900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'ca990000-0000-4000-8000-00000000000a', 'Produto', 29.90, true, 100);

insert into public.delivery_settings (restaurant_id, enabled, takeout_enabled, min_order_cents, prep_time_min, hours)
values ('a9900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', true, true, 1500, 25, '[]'::jsonb);

insert into public.delivery_zones (restaurant_id, name, fee_cents, min_order_cents, polygon)
values ('a9900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Zona', 500, 2000, '{"type":"Polygon","coordinates":[[[0,0],[0,1],[1,1],[1,0],[0,0]]]}'::jsonb);

-- Teste como anon
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

-- Chama a RPC
select private.delivery_create_order(
  'a9900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  (select id from public.delivery_zones where restaurant_id = 'a9900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' limit 1),
  'Teste', '81999990001', 'Rua Teste', -20.5, -40.1,
  '[{"product_id":"9a990000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
  'cash', 5000
) as resultado;

-- Verifica se persistiu (ainda como anon - não deve ver por RLS)
select count(*) from public.delivery_orders where customer_phone = '81999990001';

-- Verifica como superuser (reset role)
reset role;
set local request.jwt.claims to '';
select count(*) from public.delivery_orders where customer_phone = '81999990001';
select * from public.delivery_orders where customer_phone = '81999990001';

rollback;