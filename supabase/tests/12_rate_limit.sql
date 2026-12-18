-- 12_rate_limit.sql — régua de frequência do create_order
-- (auditoria 2026-10-29, item 11; migração 22_rate_limit_pedido.sql).
--
-- O que valida:
--   1. sem flood, o pedido passa (ok);
--   2. 8 pedidos criados na mesma mesa em 60s → o 9º é recusado com
--      `rate_limited` (e NENHUM pedido é criado no bloqueio);
--   3. a régua é POR MESA: outra mesa da mesma loja segue criando normal;
--   4. a janela expira: pedido antigo (> 60s) não conta, a mesa volta a
--      aceitar.
begin;
create extension if not exists pgtap;

select plan(5);

-- ---------------------------------------------------------------
-- Seed (superusuário; trigger handle_new_user cria o profile)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d1200000-0000-4000-8000-000000000001', 'donoa12@teste.local');

-- Profissional de propósito (migração 30): aqui o teste é da régua de
-- frequência, não do plano — pedido de membro em loja Básica seria recusado
-- com plan_required antes de contar o flood.
insert into public.restaurants (id, owner_id, name, slug, plan) values
  ('a1200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1200000-0000-4000-8000-000000000001',
   'Loja A 12', 'teste-rate-12', 'profissional');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a1200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1200000-0000-4000-8000-000000000001', 'dono');

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7a000012-0000-4000-8000-000000000001', 'a1200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true),
  ('7b000012-0000-4000-8000-000000000002', 'a1200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 2, true);

insert into public.categories (id, restaurant_id, name) values
  ('ca000012-0000-4000-8000-00000000000a', 'a1200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Executivos');

insert into public.products (id, restaurant_id, category_id, name, price, available) values
  ('9a000012-0000-4000-8000-00000000000a', 'a1200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca000012-0000-4000-8000-00000000000a', 'Prato 12', 39.90, true);

-- ---------------------------------------------------------------
-- 1. sem flood: pedido da mesa passa (dono logado, sem PIN)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d1200000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.create_order(
     '7a000012-0000-4000-8000-000000000001', 'Cliente', null,
     '[{"product_id":"9a000012-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     null, false) ->> 'ok'),
  'true',
  'sem flood o create_order cria o pedido'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 2-3. flood: +8 pedidos na mesma mesa em 60s → recusa e nada cria
-- ---------------------------------------------------------------
insert into public.orders (id, restaurant_id, table_id, customer_name)
select gen_random_uuid(),
       'a1200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
       '7a000012-0000-4000-8000-000000000001',
       'Flood ' || g
  from generate_series(1, 8) g;

set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d1200000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.create_order(
     '7a000012-0000-4000-8000-000000000001', 'Cliente', null,
     '[{"product_id":"9a000012-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     null, false) ->> 'error'),
  'rate_limited',
  '9º pedido em 60s é recusado com rate_limited'
);

select is(
  (select count(*) from public.orders
    where table_id = '7a000012-0000-4000-8000-000000000001'),
  9::bigint,
  'o bloqueio não criou pedido algum (1 + 8 do seed)'
);

-- ---------------------------------------------------------------
-- 4. régua é POR MESA: a mesa 2 da mesma loja segue funcionando
--    enquanto a mesa 1 está bloqueada
-- ---------------------------------------------------------------
select is(
  (private.create_order(
     '7b000012-0000-4000-8000-000000000002', 'Cliente', null,
     '[{"product_id":"9a000012-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     null, false) ->> 'ok'),
  'true',
  'outra mesa da mesma loja não é afetada pelo flood da mesa 1'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 5. janela de 60s expira: pedidos antigos não contam
-- ---------------------------------------------------------------
update public.orders
   set created_at = created_at - interval '3 minutes'
 where table_id = '7a000012-0000-4000-8000-000000000001';

set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d1200000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.create_order(
     '7a000012-0000-4000-8000-000000000001', 'Cliente', null,
     '[{"product_id":"9a000012-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     null, false) ->> 'ok'),
  'true',
  'passada a janela de 60s a mesa volta a aceitar pedidos'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
