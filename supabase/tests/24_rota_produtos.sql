-- 24_rota_produtos.sql - rota dos produtos (migração 40_rota_produtos.sql).
--
-- O que valida:
--   1. produto sem rota nasce 'cozinha' (default conservador);
--   2. o create_order grava o SNAPSHOT da rota do produto em order_items
--      (lanche → cozinha; coca → balcao);
--   3. item avulso da equipe vai pra cozinha;
--   4. mudar a rota do produto DEPOIS do pedido não reescreve a comanda
--      (snapshot - a cozinha não vê retrô).
begin;
create extension if not exists pgtap;

select plan(7);

-- ---------------------------------------------------------------
-- Seed (superusuário; a loja é Profissional - membro só pede no
-- Profissional, regra da 30)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d2400000-0000-4000-8000-000000000001', 'dono24@teste.local');

insert into public.restaurants (id, owner_id, name, slug, plan) values
  ('a2400000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'd2400000-0000-4000-8000-000000000001', 'Loja 24', 'teste-rota-24', 'profissional');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a2400000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'd2400000-0000-4000-8000-000000000001', 'dono');

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7c000024-0000-4000-8000-000000000001',
   'a2400000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true);

insert into public.categories (id, restaurant_id, name) values
  ('ca240024-0000-4000-8000-00000000000a',
   'a2400000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Lanches');

insert into public.products (id, restaurant_id, category_id, name, price, available, route) values
  ('9a240024-0000-4000-8000-00000000000a', 'a2400000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca240024-0000-4000-8000-00000000000a', 'X-Burger', 32.90, true, 'cozinha'),
  ('9b240024-0000-4000-8000-00000000000b', 'a2400000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca240024-0000-4000-8000-00000000000a', 'Coca-Cola', 7.90, true, 'balcao');

-- 1. produto sem rota cai no default conservador.
insert into public.products (id, restaurant_id, category_id, name, price, available) values
  ('9c240024-0000-4000-8000-00000000000c', 'a2400000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca240024-0000-4000-8000-00000000000a', 'Misto', 18.00, true);

select is(
  (select route from public.products
    where id = '9c240024-0000-4000-8000-00000000000c'),
  'cozinha',
  'produto sem rota nasce cozinha (default)'
);

-- ---------------------------------------------------------------
-- 2-3. create_order (membro, sem PIN) grava o snapshot
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d2400000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.create_order(
     '7c000024-0000-4000-8000-000000000001',
     'Maria',
     null,
     '[{"product_id":"9a240024-0000-4000-8000-00000000000a","quantity":1},{"product_id":"9b240024-0000-4000-8000-00000000000b","quantity":2}]'::jsonb,
     null, false, null) ->> 'ok'),
  'true',
  'pedido misto (lanche + coca) é criado'
);

select is(
  (select oi.route from public.order_items oi
     join public.orders o on o.id = oi.order_id
    where o.restaurant_id = 'a2400000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and oi.name = 'X-Burger'),
  'cozinha',
  'o lanche grava rota cozinha'
);

select is(
  (select oi.route from public.order_items oi
     join public.orders o on o.id = oi.order_id
    where o.restaurant_id = 'a2400000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and oi.name = 'Coca-Cola'),
  'balcao',
  'a coca grava rota balcao (a cozinha não a vê)'
);

select is(
  (private.create_order(
     '7c000024-0000-4000-8000-000000000001',
     'Maria',
     null,
     '[{"name":"Item avulso","unit_price":5,"quantity":1}]'::jsonb,
     null, false, null) ->> 'ok'),
  'true',
  'item avulso da equipe é aceito'
);

select is(
  (select oi.route from public.order_items oi
     join public.orders o on o.id = oi.order_id
    where o.restaurant_id = 'a2400000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and oi.name = 'Item avulso'),
  'cozinha',
  'item avulso vai pra cozinha'
);

-- ---------------------------------------------------------------
-- 5. snapshot: mudar a rota depois NÃO reescreve o pedido
-- ---------------------------------------------------------------
update public.products set route = 'cozinha'
 where id = '9b240024-0000-4000-8000-00000000000b';

select is(
  (select oi.route from public.order_items oi
     join public.orders o on o.id = oi.order_id
    where o.restaurant_id = 'a2400000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and oi.name = 'Coca-Cola'),
  'balcao',
  'mudar a rota do produto depois do pedido não reescreve a comanda'
);

commit;