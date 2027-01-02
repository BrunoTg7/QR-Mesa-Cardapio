-- 25_recibos.sql - recibos funcionais (migração 41).
--
-- O que valida:
--   1. membro emite recibo de uma conta → ok e number = 1;
--   2. segunda emissão na mesma loja → number = 2 (sequencial);
--   3. quem não é da equipe recebe `forbidden`;
--   4. insert direto de membro falha (RLS - escrita só pela RPC);
--   5. membro lê os recibos; usuário forreta lê 0;
--   6. apagar a conta deixa o recibo de pé com bill_id null (2ª via pelo
--      snapshot);
--   7. restaurante novo nasce com receipt_seq = 0 e issuer = {}.
begin;
create extension if not exists pgtap;

-- 9 asserções: os itens 5 (membro lê / forreta não) e 7 (seq / issuer) têm
-- dois testes cada.
select plan(9);

-- ---------------------------------------------------------------
-- Seed (superusuário; trigger handle_new_user cria o profile)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d1900000-0000-4000-8000-000000000001', 'dono19@teste.local'),
  ('d1900000-0000-4000-8000-000000000002', 'fora19@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'd1900000-0000-4000-8000-000000000001', 'Loja 19', 'teste-recibos-19');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'd1900000-0000-4000-8000-000000000001', 'dono');

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7c000019-0000-4000-8000-000000000001',
   'a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true);

-- Conta quitada (alvo das emissões).
insert into public.bills (
  id, restaurant_id, table_id, scope, total, status, subtotal, paid_amount
) values (
  'b1900000-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  'a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  '7c000019-0000-4000-8000-000000000001',
  'mesa', 70, 'quitada', 70, 70
);

-- ---------------------------------------------------------------
-- 1. dono emite o primeiro recibo
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d1900000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.issue_receipt(
     'b1900000-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
     70,
     '{"restaurantName":"Loja 19","total":70}'::jsonb) ->> 'ok'),
  'true',
  'membro emite recibo da conta'
);

select is(
  (private.issue_receipt(
     'b1900000-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
     70,
     '{"restaurantName":"Loja 19","total":70}'::jsonb) ->> 'number'),
  '2',
  'segunda emissão recebe number = 2 (sequencial por loja)'
);

-- ---------------------------------------------------------------
-- 2. quem não é da equipe não emite
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d1900000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (private.issue_receipt(
     'b1900000-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
     10, '{}'::jsonb) ->> 'error'),
  'forbidden',
  'usuário fora da equipe é recusado'
);

-- ---------------------------------------------------------------
-- 3. insert direto falha (RLS - escrita só pela RPC security definer)
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d1900000-0000-4000-8000-000000000001","role":"authenticated"}';

-- Escrita de cliente barrada em DOIS cadeados: sem grant de insert na tabela
-- e sem policy de insert no RLS. Qualquer um dos dois devolve 42501.
select throws_ok(
  $$insert into public.receipts (restaurant_id, bill_id, number, amount, payload)
    values ('a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            'b1900000-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 99, 10, '{}'::jsonb)$$,
  '42501',
  NULL,
  'insert direto de membro é barrado (sem grant de escrita; RLS sem policy)'
);

-- ---------------------------------------------------------------
-- 4. leitura: membro vê, forreta não vê nada
-- ---------------------------------------------------------------
select is(
  (select count(*)::text from public.receipts
    where restaurant_id = 'a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  '2',
  'membro lê os 2 recibos da própria loja'
);

set local request.jwt.claims to
  '{"sub":"d1900000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select count(*)::text from public.receipts
    where restaurant_id = 'a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  '0',
  'usuário forreta não vê recibos da loja'
);

-- ---------------------------------------------------------------
-- 5-7. fora do papel autenticado: apagar a conta e defaults
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

delete from public.bills
 where id = 'b1900000-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

select is(
  (select (bill_id is null)::text from public.receipts
    where restaurant_id = 'a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and number = 1),
  'true',
  'recibo sobrevive à exclusão da conta com bill_id null'
);

insert into public.restaurants (id, owner_id, name, slug) values
  ('a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
   'd1900000-0000-4000-8000-000000000001', 'Loja 19B', 'teste-recibos-19b');

select is(
  (select receipt_seq::text from public.restaurants
    where id = 'a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa2'),
  '0',
  'restaurante novo nasce com receipt_seq = 0'
);

select is(
  (select issuer::text from public.restaurants
    where id = 'a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa2'),
  '{}',
  'restaurante novo nasce com issuer = {}'
);

select * from finish();
rollback;
