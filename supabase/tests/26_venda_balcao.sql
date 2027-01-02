-- 26_venda_balcao.sql - venda de balcão (migração 47).
--
-- O que valida:
--   1-2.  trigger cria a mesa técnica oculta (number = 0) em cada loja;
--   3.    membro enxerga a linha técnica no painel;
--   4-9.  venda no dinheiro nos dois planos (Básico e Profissional), sem
--         taxa de serviço, com troco, pedido pago e conta quitada;
--   10-11. idempotência devolve a mesma venda sem duplicar;
--   12-14. falha de pagamento (troco negativo) faz rollback do pedido/conta;
--   15-16. vendas sequenciais no Básico não colidem com counter_busy;
--   17-18. Profissional também vende no balcão sem taxa;
--   19-20. garçom e usuário fora da equipe não vendem no balcão;
--   21.    não-membro não cria pedido direto na mesa de balcão;
--   22.    open_table_session não abre o balcão pelo número 0;
--   23-24. anon não vê a mesa de balcão;
--   25.    gate de plano continua valendo para pedido de equipe em mesa física.
begin;
create extension if not exists pgtap;

select plan(25);

-- ---------------------------------------------------------------
-- Seed (superusuário)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d2600000-0000-4000-8000-000000000001', 'dono26@teste.local'),
  ('d2600000-0000-4000-8000-000000000002', 'caixa26@teste.local'),
  ('d2600000-0000-4000-8000-000000000003', 'garcom26@teste.local'),
  ('d2600000-0000-4000-8000-000000000004', 'donop26@teste.local'),
  ('d2600000-0000-4000-8000-000000000005', 'fora26@teste.local');

-- A = Básico; P = Profissional.
insert into public.restaurants (id, owner_id, name, slug, plan) values
  ('a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2600000-0000-4000-8000-000000000001',
   'Loja Balcão Básico 26', 'teste-balcao-26-basico', 'basico'),
  ('b2600000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd2600000-0000-4000-8000-000000000004',
   'Loja Balcão Pro 26', 'teste-balcao-26-pro', 'profissional');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2600000-0000-4000-8000-000000000001', 'dono'),
  ('a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2600000-0000-4000-8000-000000000002', 'caixa'),
  ('a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2600000-0000-4000-8000-000000000003', 'garcom'),
  ('b2600000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd2600000-0000-4000-8000-000000000004', 'dono');

-- Mesa física para o gate de plano e o teste de sessão.
insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7a260000-0000-4000-8000-000000000001', 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true),
  ('7b260000-0000-4000-8000-000000000001', 'b2600000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 1, true);

insert into public.categories (id, restaurant_id, name) values
  ('ca260000-0000-4000-8000-00000000000a', 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Bebidas'),
  ('cb260000-0000-4000-8000-00000000000b', 'b2600000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'Bebidas');

insert into public.products (id, restaurant_id, category_id, name, price, available) values
  ('9a260000-0000-4000-8000-00000000000a', 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca260000-0000-4000-8000-00000000000a', 'Água mineral 500ml', 10.00, true),
  ('9b260000-0000-4000-8000-00000000000b', 'b2600000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   'cb260000-0000-4000-8000-00000000000b', 'Refrigerante lata', 20.00, true);

-- Guarda o UUID da linha técnica (gerado pelo trigger) para usá-lo em chamadas
-- impersonadas de não-membros, que não conseguem enxergá-la pela RLS.
select set_config(
  'test26.counter_a',
  (select id::text from public.restaurant_tables
    where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and is_counter),
  true
);

-- ---------------------------------------------------------------
-- 1-2. trigger cria a mesa técnica em cada restaurante
-- ---------------------------------------------------------------
select is(
  (select count(*) from public.restaurant_tables
    where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and is_counter),
  1::bigint,
  'trigger cria exatamente uma mesa técnica de balcão por restaurante'
);

select is(
  (select number::text from public.restaurant_tables
    where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and is_counter),
  '0',
  'mesa técnica de balcão usa number = 0'
);

-- ---------------------------------------------------------------
-- 3-14. caixa no plano Básico
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d2600000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select count(*) from public.restaurant_tables
    where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and is_counter),
  1::bigint,
  'membro do painel enxerga a linha técnica do balcão'
);

select is(
  (private.counter_sale(
     'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     '[{"product_id":"9a260000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'cash', 20, 'balcao-26-1') ->> 'ok'),
  'true',
  'caixa vende no dinheiro no plano Básico (balcão não exige Profissional)'
);

select is(
  (select status from public.bills
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                         and is_counter)),
  'quitada',
  'conta do balcão nasce e fecha quitada na mesma transação'
);

select is(
  (select total::text from public.bills
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                         and is_counter)),
  '10.00',
  'total do balcão é o do catálogo, sem taxa de serviço'
);

select is(
  (select service_fee::text from public.bills
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                         and is_counter)),
  '0.00',
  'taxa de serviço fica zerada no balcão mesmo com config padrão (10%)'
);

select is(
  (select status from public.orders
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                         and is_counter)),
  'paid',
  'pedido do balcão fica pago na venda'
);

select is(
  (select (method = 'cash' and status = 'approved' and amount = 10.00
           and received_amount = 20.00 and change_amount = 10.00)
     from public.payment_transactions
    where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and idempotency_key = 'balcao-26-1'),
  true,
  'pagamento em dinheiro registra recebido e troco corretos'
);

-- Idempotência: repetir a mesma chave devolve a venda original.
select is(
  (private.counter_sale(
     'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     '[{"product_id":"9a260000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'cash', 20, 'balcao-26-1') ->> 'idempotent'),
  'true',
  'retry com a mesma chave devolve a venda original'
);

select is(
  (select count(*) from public.orders
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                         and is_counter)),
  1::bigint,
  'retry idempotente não cria segundo pedido'
);

-- Falha de pagamento: troco negativo precisa desfazer pedido/conta/estoque.
select is(
  (private.counter_sale(
     'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     '[{"product_id":"9a260000-0000-4000-8000-00000000000a","quantity":2}]'::jsonb,
     'cash', 5, 'balcao-26-falha') ->> 'error'),
  'change_negative',
  'dinheiro insuficiente devolve change_negative'
);

select is(
  (select count(*) from public.orders
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                         and is_counter)),
  1::bigint,
  'rollback do pagamento não deixa pedido aberto no balcão'
);

select is(
  (select count(*) from public.bills
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                         and is_counter)),
  1::bigint,
  'rollback do pagamento não deixa conta aberta no balcão'
);

-- Nova venda sequencial (a anterior foi quitada; não pode dar counter_busy).
select is(
  (private.counter_sale(
     'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     '[{"product_id":"9a260000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'cash', 10, 'balcao-26-2') ->> 'ok'),
  'true',
  'segunda venda sequencial no Básico funciona sem counter_busy'
);

select is(
  (select count(*) from public.orders
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                         and is_counter)),
  2::bigint,
  'segunda venda criou o segundo pedido'
);

-- ---------------------------------------------------------------
-- 17-18. dono no plano Profissional
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d2600000-0000-4000-8000-000000000004","role":"authenticated"}';

select is(
  (private.counter_sale(
     'b2600000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
     '[{"product_id":"9b260000-0000-4000-8000-00000000000b","quantity":1}]'::jsonb,
     'cash', 20, 'balcao-26-pro') ->> 'ok'),
  'true',
  'venda de balcão funciona no plano Profissional'
);

select is(
  (select total::text = '20.00' and service_fee = 0
     from public.bills
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'b2600000-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
                         and is_counter)),
  true,
  'venda no Profissional também fecha sem taxa de serviço'
);

-- ---------------------------------------------------------------
-- 19-21. permissões
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d2600000-0000-4000-8000-000000000003","role":"authenticated"}';

select is(
  (private.counter_sale(
     'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     '[{"product_id":"9a260000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'cash', 10, 'balcao-26-garcom') ->> 'error'),
  'forbidden',
  'garçom não pode vender no balcão'
);

set local request.jwt.claims to
  '{"sub":"d2600000-0000-4000-8000-000000000005","role":"authenticated"}';

select is(
  (private.counter_sale(
     'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     '[{"product_id":"9a260000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'cash', 10, 'balcao-26-fora') ->> 'error'),
  'forbidden',
  'usuário fora da equipe não pode vender no balcão'
);

select is(
  (private.create_order(
     current_setting('test26.counter_a')::uuid,
     'Cliente QR', null,
     '[{"product_id":"9a260000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     null, false, null) ->> 'error'),
  'forbidden',
  'não-membro não cria pedido direto na mesa de balcão'
);

-- ---------------------------------------------------------------
-- 22-24. balcão invisível para o cliente anônimo
-- ---------------------------------------------------------------
reset role;
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.open_table_session('teste-balcao-26-basico', 0, null, null) ->> 'error'),
  'table_inactive',
  'open_table_session não abre o balcão pelo número 0'
);

select is(
  (select count(*) from public.restaurant_tables
    where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  1::bigint,
  'anon só vê a mesa física (balcão oculto pela RLS)'
);

select is(
  (select count(*) from public.restaurant_tables
    where restaurant_id = 'a2600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and is_counter),
  0::bigint,
  'anon não vê a linha técnica mesmo podendo ler a coluna is_counter'
);

-- ---------------------------------------------------------------
-- 25. gate de plano intacto para mesa física (não-balcão)
-- ---------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d2600000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.create_order(
     '7a260000-0000-4000-8000-000000000001', 'Mesa 1', null,
     '[{"product_id":"9a260000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     null, false, null) ->> 'error'),
  'plan_required',
  'pedido de equipe em mesa física na Básica continua barrado pelo plano'
);

select * from finish();
rollback;
