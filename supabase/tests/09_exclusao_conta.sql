-- 09_exclusao_conta.sql — LGPD: exclusão completa de conta/loja (auditoria
-- 2026-10-29, item D-4; migração 19_exclusao_conta.sql).
--
-- O que valida:
--   1. apagar a linha do restaurante leva TUDO em cascata (produtos, códigos,
--      mesas, pedidos, itens, contas, vínculos e transações) — era isso que
--      os ON DELETE RESTRICT antigos impediam;
--   2. a proteção original permanece: excluir ISOLADO uma categoria com
--      produtos ou uma mesa com histórico continua recusado (23503).
--
-- `set constraints all immediate` replica o comportamento do PostgREST (um
-- statement por transação): checagem de FK no fim do statement, que é o que
-- acontece em produção.
begin;
create extension if not exists pgtap;

select plan(12);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora de impersonation)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d0d0d0d0-0d0d-4d0d-8d0d-d0d0d0d0d001', 'donoa09@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9', 'd0d0d0d0-0d0d-4d0d-8d0d-d0d0d0d0d001',
   'Restaurante Exclusão', 'teste-lgpd-09');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9', 'd0d0d0d0-0d0d-4d0d-8d0d-d0d0d0d0d001', 'dono');

insert into public.categories (id, restaurant_id, name) values
  ('c9000000-0000-4000-8000-000000000009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9', 'Executivos');

insert into public.products (id, restaurant_id, category_id, name, price) values
  ('f9000000-0000-4000-8000-000000000009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
   'c9000000-0000-4000-8000-000000000009', 'Frango grelhado', 32.50);

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7a000000-0000-4000-8000-000000000009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9', 9, true);

insert into public.orders (id, restaurant_id, table_id, customer_name) values
  ('0d000000-0000-4000-8000-000000000009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
   '7a000000-0000-4000-8000-000000000009', 'Cliente LGPD');

insert into public.order_items (id, order_id, product_id, name, unit_price, quantity) values
  ('17000000-0000-4000-8000-000000000009', '0d000000-0000-4000-8000-000000000009',
   'f9000000-0000-4000-8000-000000000009', 'Frango grelhado', 32.50, 1);

insert into public.bills (id, restaurant_id, table_id, total, closed_by) values
  ('b9000000-0000-4000-8000-000000000009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
   '7a000000-0000-4000-8000-000000000009', 32.50, 'd0d0d0d0-0d0d-4d0d-8d0d-d0d0d0d0d001');

insert into public.bill_orders (bill_id, order_id) values
  ('b9000000-0000-4000-8000-000000000009', '0d000000-0000-4000-8000-000000000009');

insert into public.payment_transactions (
  id, restaurant_id, bill_id, table_id, method, amount, status
) values
  ('99000000-0000-4000-8000-000000000009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
   'b9000000-0000-4000-8000-000000000009', '7a000000-0000-4000-8000-000000000009',
   'pix', 32.50, 'approved');

-- Fase 1 roda com as constraints DEFERRED (default da migração 19, que é o
-- commit por statement do PostgREST em produção): o cascade inteiro rola
-- antes da checagem de FK — era justamente isso que o RESTRICT antigo
-- bloqueava no meio do caminho.

-- ---------------------------------------------------------------
-- 1. exclusão completa da loja em cascata (o fix da migração 19)
-- ---------------------------------------------------------------
select lives_ok(
  'delete from public.restaurants where id = ''aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9''',
  'loja com produto, pedido, conta e transação apaga em cascata (migração 19)'
);

select is((select count(*) from public.products
             where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9'),
           0::bigint, 'produtos apagados na exclusão da loja');
select is((select count(*) from public.categories
             where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9'),
           0::bigint, 'categorias apagadas na exclusão da loja');
select is((select count(*) from public.restaurant_tables
             where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9'),
           0::bigint, 'mesas apagadas na exclusão da loja');
select is((select count(*) from public.orders
             where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9'),
           0::bigint, 'pedidos apagados na exclusão da loja');
select is((select count(*) from public.order_items
             where order_id = '0d000000-0000-4000-8000-000000000009'),
           0::bigint, 'itens do pedido apagados na exclusão da loja');
select is((select count(*) from public.bills
             where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9'),
           0::bigint, 'contas apagadas na exclusão da loja');
select is((select count(*) from public.bill_orders
             where bill_id = 'b9000000-0000-4000-8000-000000000009'),
           0::bigint, 'vínculos conta×pedido apagados na exclusão da loja');
select is((select count(*) from public.payment_transactions
             where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9'),
           0::bigint, 'transações apagadas na exclusão da loja');
select is((select count(*) from public.restaurant_members
             where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9'),
           0::bigint, 'membros removidos na exclusão da loja');

-- ---------------------------------------------------------------
-- 2. proteção original permanece no caso isolado
--
-- LIGAMOS o modo IMMEDIATE aqui: é o comportamento do PostgREST quando um
-- statement isolado comita (categoria com produtos / mesa com histórico →
-- 23503 na hora). Sem isso, dentro da transação aberta do pgTAP a checagem
-- deferred só dispararia no commit — e o script termina em rollback.
-- ---------------------------------------------------------------
set constraints all immediate;

insert into public.restaurants (id, owner_id, name, slug) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb9', 'd0d0d0d0-0d0d-4d0d-8d0d-d0d0d0d0d001',
   'Restaurante Protegido', 'teste-lgpd-09-b');
insert into public.categories (id, restaurant_id, name) values
  ('c9000000-0000-4000-8000-00000000000a', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb9', 'Bebidas');
insert into public.products (id, restaurant_id, category_id, name, price) values
  ('f9000000-0000-4000-8000-00000000000a', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb9',
   'c9000000-0000-4000-8000-00000000000a', 'Suco', 12.00);
insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7a000000-0000-4000-8000-00000000000a', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb9', 1, true);
insert into public.orders (id, restaurant_id, table_id, customer_name) values
  ('0d000000-0000-4000-8000-00000000000a', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb9',
   '7a000000-0000-4000-8000-00000000000a', 'Cliente Protegido');

select throws_ok(
  'delete from public.categories where id = ''c9000000-0000-4000-8000-00000000000a''',
  '23503',
  null,
  'excluir categoria com produtos continua bloqueado (proteção da migração 19)'
);

select throws_ok(
  'delete from public.restaurant_tables where id = ''7a000000-0000-4000-8000-00000000000a''',
  '23503',
  null,
  'excluir mesa com pedidos continua bloqueada (proteção da migração 19)'
);

select finish();
rollback;
