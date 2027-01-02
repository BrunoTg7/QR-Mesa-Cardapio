-- 13_caixa.sql - caixa do dia (migração 23).
--
-- O que valida:
--   1. dono abre o caixa com fundo de troco;
--   2. não existe segundo caixa aberto na mesma loja (`already_open`);
--   3. quem não é da equipe recebe `forbidden`;
--   4. sangria e suprimento são lançados;
--   5. o resumo soma só dinheiro no esperado (cartão entra no total geral);
--   6. fechar o caixa grava contado/esperado e a diferença;
--   7. sessão fechada recusa novo movimento;
--   8. depois de fechar, a loja pode abrir um caixa novo.
begin;
create extension if not exists pgtap;

select plan(11);

-- ---------------------------------------------------------------
-- Seed (superusuário; trigger handle_new_user cria o profile)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d1300000-0000-4000-8000-000000000001', 'dono13@teste.local'),
  ('d1300000-0000-4000-8000-000000000002', 'fora13@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'd1300000-0000-4000-8000-000000000001', 'Loja 13', 'teste-caixa-13');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'd1300000-0000-4000-8000-000000000001', 'dono');

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7c000013-0000-4000-8000-000000000001',
   'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true);

-- Conta quitada com dois recebimentos aprovados (50 dinheiro + 20 crédito).
insert into public.bills (
  id, restaurant_id, table_id, scope, total, status, subtotal, paid_amount
) values (
  'b1300000-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  '7c000013-0000-4000-8000-000000000001',
  'mesa', 70, 'quitada', 70, 70
);

-- ---------------------------------------------------------------
-- 1. dono abre o caixa
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d1300000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.open_cash_session(
     'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 100) ->> 'ok'),
  'true',
  'dono abre o caixa com fundo de 100'
);

-- ---------------------------------------------------------------
-- 2. segundo caixa aberto é recusado
-- ---------------------------------------------------------------
select is(
  (private.open_cash_session(
     'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 50) ->> 'error'),
  'already_open',
  'não existe segundo caixa aberto na mesma loja'
);

-- ---------------------------------------------------------------
-- 3. quem não é da equipe não abre
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d1300000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (private.open_cash_session(
     'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 10) ->> 'error'),
  'forbidden',
  'usuário fora da equipe é recusado'
);

set local request.jwt.claims to
  '{"sub":"d1300000-0000-4000-8000-000000000001","role":"authenticated"}';

-- ---------------------------------------------------------------
-- 4-5. sangria e suprimento
-- ---------------------------------------------------------------
select is(
  (private.register_cash_movement(
     (select id from public.cash_sessions
       where restaurant_id = 'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
         and status = 'aberta'),
     'sangria', 30, 'Retirada para o cofre') ->> 'ok'),
  'true',
  'sangria de 30 é lançada'
);

select is(
  (private.register_cash_movement(
     (select id from public.cash_sessions
       where restaurant_id = 'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
         and status = 'aberta'),
     'suprimento', 10, 'Troco extra') ->> 'ok'),
  'true',
  'suprimento de 10 é lançado'
);

reset role;
set local request.jwt.claims to '';

-- Recebimentos aprovados DEPOIS da abertura (janela da sessão).
insert into public.payment_transactions (
  restaurant_id, bill_id, table_id, scope, method, status,
  integration, amount, created_by, paid_at
) values
  ('a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'b1300000-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
   '7c000013-0000-4000-8000-000000000001',
   'mesa', 'cash', 'approved', 'manual', 50,
   'd1300000-0000-4000-8000-000000000001', now()),
  ('a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'b1300000-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
   '7c000013-0000-4000-8000-000000000001',
   'mesa', 'credit_card', 'approved', 'manual', 20,
   'd1300000-0000-4000-8000-000000000001', now());

set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d1300000-0000-4000-8000-000000000001","role":"authenticated"}';

-- ---------------------------------------------------------------
-- 6-8. resumo: esperado = 100 + 50 − 30 + 10 = 130
-- ---------------------------------------------------------------
select is(
  (private.cash_summary(
     (select id from public.cash_sessions
       where restaurant_id = 'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
         and status = 'aberta')
   ) ->> 'expected_cash')::numeric,
  130.00,
  'esperado em dinheiro = fundo + dinheiro − sangria + suprimento'
);

select is(
  (private.cash_summary(
     (select id from public.cash_sessions
       where restaurant_id = 'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
         and status = 'aberta')
   ) ->> 'cash')::numeric,
  50.00,
  'só o dinheiro entra no esperado em espécie'
);

select is(
  (private.cash_summary(
     (select id from public.cash_sessions
       where restaurant_id = 'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
         and status = 'aberta')
   ) ->> 'total')::numeric,
  70.00,
  'total geral soma todas as formas aprovadas'
);

-- ---------------------------------------------------------------
-- 9. fechar com 120 contados → diferença −10
-- ---------------------------------------------------------------
select is(
  (private.close_cash_session(
     (select id from public.cash_sessions
       where restaurant_id = 'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
         and status = 'aberta'),
     120, 'Faltou troco') ->> 'difference')::numeric,
  -10.00,
  'fechamento grava a diferença entre contado e esperado'
);

-- ---------------------------------------------------------------
-- 10. sessão fechada recusa movimento
-- ---------------------------------------------------------------
select is(
  (private.register_cash_movement(
     (select id from public.cash_sessions
       where restaurant_id = 'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
       order by opened_at desc limit 1),
     'sangria', 5, 'Depois de fechar') ->> 'error'),
  'session_closed',
  'sessão fechada recusa novo movimento'
);

-- ---------------------------------------------------------------
-- 11. depois de fechar, abre um caixa novo
-- ---------------------------------------------------------------
select is(
  (private.open_cash_session(
     'a1300000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 80) ->> 'ok'),
  'true',
  'loja abre um caixa novo depois do fechamento'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
