-- 10_mesa_qr_leitura.sql — leitura do cliente amarrada à própria mesa
-- (auditoria 2026-10-29, item D-6; migração 20_leitura_mesa_por_segredo.sql).
--
-- O que valida:
--   1. anon NÃO lê pedidos/contas/transações direto — nem da mesa ativa da
--      própria loja nem de outra loja (policies QR de leitura removidas);
--   2. a RPC private.table_orders/table_bill devolve a comanda/conta da
--      mesa SOMENTE com o qr_secret correto (quem escaneou o QR);
--   3. segredo errado OU segredo de outra loja → invalid_qr_key;
--   4. a equipe logada (membro) continua lendo direto, sem chave.
begin;
create extension if not exists pgtap;

select plan(10);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d1000000-0000-4000-8000-000000000001', 'donoa10@teste.local'),
  ('d1000000-0000-4000-8000-000000000002', 'donob10@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('a1000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1000000-0000-4000-8000-000000000001',
   'Restaurante QR A', 'teste-qr-10-a'),
  ('b1000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd1000000-0000-4000-8000-000000000002',
   'Restaurante QR B', 'teste-qr-10-b');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a1000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1000000-0000-4000-8000-000000000001', 'dono'),
  ('b1000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd1000000-0000-4000-8000-000000000002', 'dono');

-- Mesa ativa de cada loja com o segredo do QR impresso.
insert into public.restaurant_tables (id, restaurant_id, number, active, qr_secret) values
  ('7a000010-0000-4000-8000-000000000001', 'a1000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   1, true, 'a1a1a1a1-0000-4000-8000-000000000001'),
  ('7b000010-0000-4000-8000-000000000001', 'b1000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   1, true, 'b1b1b1b1-0000-4000-8000-000000000002');

insert into public.categories (id, restaurant_id, name) values
  ('ca000010-0000-4000-8000-00000000000a', 'a1000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Executivos'),
  ('cb000010-0000-4000-8000-00000000000b', 'b1000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'Executivos');

insert into public.products (id, restaurant_id, category_id, name, price, available) values
  ('9a000010-0000-4000-8000-00000000000a', 'a1000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca000010-0000-4000-8000-00000000000a', 'Prato A', 45.90, true),
  ('9b000010-0000-4000-8000-00000000000b', 'b1000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   'cb000010-0000-4000-8000-00000000000b', 'Prato B', 39.90, true);

insert into public.orders (id, restaurant_id, table_id, customer_name) values
  ('0a000010-0000-4000-8000-000000000001', 'a1000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a000010-0000-4000-8000-000000000001', 'Cliente QR A'),
  ('0b000010-0000-4000-8000-000000000002', 'b1000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   '7b000010-0000-4000-8000-000000000001', 'Cliente QR B');

insert into public.order_items (id, order_id, product_id, name, unit_price, quantity) values
  ('1a000010-0000-4000-8000-000000000001', '0a000010-0000-4000-8000-000000000001',
   '9a000010-0000-4000-8000-00000000000a', 'Prato A', 45.90, 1);

insert into public.bills (id, restaurant_id, table_id, scope, status, total) values
  ('ba000010-0000-4000-8000-000000000001', 'a1000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a000010-0000-4000-8000-000000000001', 'mesa', 'aberta', 45.90),
  ('bb000010-0000-4000-8000-000000000002', 'b1000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   '7b000010-0000-4000-8000-000000000001', 'mesa', 'aberta', 39.90);

insert into public.payment_transactions (
  id, restaurant_id, bill_id, table_id, method, amount, status
) values
  ('9a000010-0000-4000-8000-000000000001', 'a1000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ba000010-0000-4000-8000-000000000001', '7a000010-0000-4000-8000-000000000001',
   'pix', 45.90, 'approved');

-- ---------------------------------------------------------------
-- 1-3. anon sem leitura direta (policies QR removidas pela migração 20)
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (select count(*) from public.orders), 0::bigint,
  'anon não lê pedidos direto — nem da própria loja nem de outra'
);

select is(
  (select count(*) from public.bills), 0::bigint,
  'anon não lê contas direto (bills_select_qr removida)'
);

select is(
  (select count(*) from public.payment_transactions), 0::bigint,
  'anon não lê transações direto (payment_transactions_select_qr removida)'
);

-- ---------------------------------------------------------------
-- 4-5. RPC com o segredo certo devolve a comanda da própria mesa
-- ---------------------------------------------------------------
select is(
  (private.table_orders('7a000010-0000-4000-8000-000000000001',
                        'a1a1a1a1-0000-4000-8000-000000000001') ->> 'ok'),
  'true',
  'RPC table_orders aceita o qr_secret do QR impresso'
);

select is(
  jsonb_array_length(
    private.table_orders('7a000010-0000-4000-8000-000000000001',
                         'a1a1a1a1-0000-4000-8000-000000000001') -> 'orders'),
  1,
  'RPC devolve o pedido aberto da mesa com itens embutidos'
);

-- ---------------------------------------------------------------
-- 6-7. segredo errado e segredo de OUTRA loja → recusados
-- ---------------------------------------------------------------
select is(
  (private.table_orders('7a000010-0000-4000-8000-000000000001',
                        'c2c2c2c2-0000-4000-8000-000000000099') ->> 'error'),
  'invalid_qr_key',
  'RPC table_orders recusa segredo errado'
);

select is(
  (private.table_orders('7a000010-0000-4000-8000-000000000001',
                        'b1b1b1b1-0000-4000-8000-000000000002') ->> 'error'),
  'invalid_qr_key',
  'segredo da loja B não abre a mesa da loja A (cross-tenant)'
);

-- ---------------------------------------------------------------
-- 8-9. conta aberta da própria mesa via RPC
-- ---------------------------------------------------------------
select is(
  (private.table_bill('7a000010-0000-4000-8000-000000000001',
                      'a1a1a1a1-0000-4000-8000-000000000001') -> 'bill' ->> 'id'),
  'ba000010-0000-4000-8000-000000000001',
  'RPC table_bill devolve a conta aberta da própria mesa'
);

select is(
  (private.table_bill('7a000010-0000-4000-8000-000000000001',
                      'c2c2c2c2-0000-4000-8000-000000000099') ->> 'error'),
  'invalid_qr_key',
  'RPC table_bill recusa segredo errado'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 10. equipe logada: leitura direta continua funcionando (sem chave)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select count(*) from public.orders
    where table_id = '7a000010-0000-4000-8000-000000000001'),
  1::bigint,
  'membro donoA continua lendo os pedidos da própria loja direto'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
