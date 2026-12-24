-- 23_cancelamento_pedidos.sql — cancelamento de pedidos (migração
-- 39_cancelamento_pedidos.sql).
--
-- O que valida:
--   1. o cliente do QR (anon) só cancela com o segredo certo (`invalid_qr_key`);
--   2. a janela de 60s é conferida NO SERVIDOR (`window_expired`);
--   3. pedido pago não cancela (`status_not_cancellable`) e pedido de outra
--      mesa nem aparece (`order_not_found`);
--   4. o cancelamento do cliente dentro da janela funciona;
--   5. membro (equipe) cancela sem chave e sem janela;
--   6. `cancel_table`: cozinha e não-membro levam `forbidden`; dono/gerente/
--      caixa cancelam pedidos abertos + contas abertas + liberam a sessão,
--      deixando o pedido pago intacto (histórico).
begin;
create extension if not exists pgtap;

select plan(15);

-- ---------------------------------------------------------------
-- Seed (superusuário; trigger handle_new_user cria o profile)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d2300000-0000-4000-8000-000000000001', 'dono23@teste.local'),
  ('d2300000-0000-4000-8000-000000000002', 'cozinha23@teste.local'),
  ('d2300000-0000-4000-8000-000000000003', 'fora23@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'd2300000-0000-4000-8000-000000000001', 'Loja 23', 'teste-cancelamento-23');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'd2300000-0000-4000-8000-000000000001', 'dono'),
  ('a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'd2300000-0000-4000-8000-000000000002', 'cozinha');

insert into public.restaurant_tables (id, restaurant_id, number, active, qr_secret,
                                      session_active, session_opened_by, session_opened_at) values
  ('7c000023-0000-4000-8000-000000000001',
   'a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true,
   'e2300000-0000-4000-8000-000000000001', true,
   'd2300000-0000-4000-8000-000000000001', now()),
  ('7c000023-0000-4000-8000-000000000002',
   'a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 2, true,
   'e2300000-0000-4000-8000-000000000002', false, '', null);

insert into public.table_pins (table_id, pin_code) values
  ('7c000023-0000-4000-8000-000000000001', '4821');

-- Pedidos da mesa 1: novo (janela aberta), velho (2 min — janela fechada),
-- preparando, pronto e PAGO (histórico — nunca cancela).
insert into public.orders (id, restaurant_id, table_id, customer_name, status, created_at, paid_at) values
  ('0a000023-0000-4000-8000-000000000001', 'a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c000023-0000-4000-8000-000000000001', 'Novo', 'received', now(), null),
  ('0a000023-0000-4000-8000-000000000002', 'a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c000023-0000-4000-8000-000000000001', 'Velho', 'received',
   now() - interval '2 minutes', null),
  ('0a000023-0000-4000-8000-000000000003', 'a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c000023-0000-4000-8000-000000000001', 'Preparando', 'preparing',
   now() - interval '5 minutes', null),
  ('0a000023-0000-4000-8000-000000000004', 'a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c000023-0000-4000-8000-000000000001', 'Pronto', 'ready',
   now() - interval '30 minutes', null),
  ('0a000023-0000-4000-8000-000000000005', 'a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c000023-0000-4000-8000-000000000001', 'Pago', 'paid',
   now() - interval '1 hour', now()),
  -- Pedido de OUTRA mesa (mesma loja): `order_not_found` na mesa 1.
  ('0a000023-0000-4000-8000-000000000006', 'a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c000023-0000-4000-8000-000000000002', 'Outra mesa', 'received', now(), null);

-- Conta aberta da mesa 1, vinculada ao pedido "Preparando".
insert into public.bills (id, restaurant_id, table_id, scope, status, total, subtotal, paid_amount) values
  ('b2300000-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'a2300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c000023-0000-4000-8000-000000000001', 'mesa', 'aberta', 50, 50, 0);

insert into public.bill_orders (bill_id, order_id) values
  ('b2300000-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
   '0a000023-0000-4000-8000-000000000003');

-- ---------------------------------------------------------------
-- 1-4. Cliente do QR (anon): guardas
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.cancel_table_order(
     '7c000023-0000-4000-8000-000000000001',
     'e2300000-0000-4000-8000-000000000099',
     '0a000023-0000-4000-8000-000000000001') ->> 'error'),
  'invalid_qr_key',
  'anon com segredo errado não cancela'
);

select is(
  (private.cancel_table_order(
     '7c000023-0000-4000-8000-000000000001',
     'e2300000-0000-4000-8000-000000000001',
     '0a000023-0000-4000-8000-000000000002') ->> 'error'),
  'window_expired',
  'pedido com mais de 60s sai da janela (conferida no servidor)'
);

select is(
  (private.cancel_table_order(
     '7c000023-0000-4000-8000-000000000001',
     'e2300000-0000-4000-8000-000000000001',
     '0a000023-0000-4000-8000-000000000005') ->> 'error'),
  'status_not_cancellable',
  'pedido pago não cancela'
);

select is(
  (private.cancel_table_order(
     '7c000023-0000-4000-8000-000000000001',
     'e2300000-0000-4000-8000-000000000001',
     '0a000023-0000-4000-8000-000000000006') ->> 'error'),
  'order_not_found',
  'pedido de outra mesa não cancela pela mesa 1'
);

-- ---------------------------------------------------------------
-- 5-6. Cliente do QR: dentro da janela, com o segredo certo
-- ---------------------------------------------------------------
select is(
  (private.cancel_table_order(
     '7c000023-0000-4000-8000-000000000001',
     'e2300000-0000-4000-8000-000000000001',
     '0a000023-0000-4000-8000-000000000001') ->> 'ok'),
  'true',
  'anon cancela o próprio pedido dentro dos 60s'
);

-- A conferência do status sai pelo superusuário: a RLS de anon não devolve
-- pedido sem sessão amarrada ao segredo (o app lê via RPC `table_orders`, não
-- por select direto). O cancel em si já foi comprovado pelo ok=true acima.
set local role postgres;
select is(
  (select status from public.orders
    where id = '0a000023-0000-4000-8000-000000000001'),
  'cancelled',
  'o pedido do cliente vira cancelled'
);
set local role anon;

-- ---------------------------------------------------------------
-- 7-8. Equipe (membro): sem chave e sem janela
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d2300000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.cancel_table_order(
     '7c000023-0000-4000-8000-000000000001',
     null,
     '0a000023-0000-4000-8000-000000000004') ->> 'ok'),
  'true',
  'membro cancela pedido pronto sem chave e sem janela'
);

select is(
  (select status from public.orders
    where id = '0a000023-0000-4000-8000-000000000004'),
  'cancelled',
  'o pedido pronto do membro vira cancelled'
);

-- ---------------------------------------------------------------
-- 9-10. cancel_table: papéis
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d2300000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (private.cancel_table('7c000023-0000-4000-8000-000000000001') ->> 'error'),
  'forbidden',
  'cozinha não cancela a mesa'
);

set local request.jwt.claims to
  '{"sub":"d2300000-0000-4000-8000-000000000003","role":"authenticated"}';

select is(
  (private.cancel_table('7c000023-0000-4000-8000-000000000001') ->> 'error'),
  'forbidden',
  'quem não é da equipe não cancela a mesa'
);

-- ---------------------------------------------------------------
-- 11-15. cancel_table: dono — pedidos + conta + sessão, pago intacto
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d2300000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.cancel_table('7c000023-0000-4000-8000-000000000001') ->> 'ok'),
  'true',
  'dono cancela a mesa'
);

select is(
  (private.cancel_table('7c000023-0000-4000-8000-000000000002') ->> 'cancelled_orders'),
  '1',
  'cancel_table na mesa 2 derruba o único pedido aberto dela'
);

select is(
  (select count(*) from public.orders
    where table_id = '7c000023-0000-4000-8000-000000000001'
      and status = 'cancelled'),
  4::bigint,
  'a mesa 1 termina com 4 pedidos cancelados (novo, velho, preparando e pronto)'
);

select is(
  (select status from public.orders
    where id = '0a000023-0000-4000-8000-000000000005'),
  'paid',
  'o pedido pago fica intacto (histórico financeiro)'
);

select ok(
  (select status from public.bills
    where id = 'b2300000-bbbb-4bbb-8bbb-bbbbbbbbbbb1') = 'cancelled'
  and not exists (select 1 from public.bill_orders
    where bill_id = 'b2300000-bbbb-4bbb-8bbb-bbbbbbbbbbb1')
  and not exists (select 1 from public.table_pins
    where table_id = '7c000023-0000-4000-8000-000000000001')
  and (select session_active from public.restaurant_tables
    where id = '7c000023-0000-4000-8000-000000000001') = false,
  'conta cancelada + links removidos + sessão liberada + PIN apagado'
);

commit;