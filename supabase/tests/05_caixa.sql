-- 05_caixa.sql — isolamento de contas e transações (spec §4, linha 5).
-- Policies/grants:
--   bills:              01:549-562 (select membro; insert dono/gerente/caixa;
--                       update só dono/gerente) + 01:605 grant p/ authenticated
--   payment_transactions: 14:236-241 (select = membro; escrita revogada —
--                       só service_role) + 14:1054-1060 (leitura QR anon de
--                       mesa ativa)
begin;
create extension if not exists pgtap;

select plan(10);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'donoa05@teste.local'),
  ('22222222-2222-4222-8222-222222222222', 'donob05@teste.local'),
  ('33333333-3333-4333-8333-333333333333', 'gerentea05@teste.local'),
  ('44444444-4444-4444-8444-444444444444', 'cozinhaa05@teste.local'),
  ('55555555-5555-4555-8555-555555555555', 'caixaa05@teste.local'),
  ('66666666-6666-4666-8666-666666666666', 'outsider05@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111',
   'Restaurante A', 'teste-rls-a-05'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222',
   'Restaurante B', 'teste-rls-b-05');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'dono'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '33333333-3333-4333-8333-333333333333', 'gerente'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '44444444-4444-4444-8444-444444444444', 'cozinha'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '55555555-5555-4555-8555-555555555555', 'caixa'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222', 'dono');

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7a000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true);

insert into public.bills (id, restaurant_id, table_id, total, closed_by) values
  ('b1000000-0000-4000-8000-00000000000a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a000000-0000-4000-8000-000000000001', 120.00, '11111111-1111-4111-8111-111111111111');

insert into public.payment_transactions (
  id, restaurant_id, bill_id, table_id, method, amount, status
) values
  ('99000000-0000-4000-8000-00000000000a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'b1000000-0000-4000-8000-00000000000a', '7a000000-0000-4000-8000-000000000001',
   'pix', 55.00, 'approved');

-- ---------------------------------------------------------------
-- caixaA: cria conta, lê contas/transações; NÃO atualiza conta
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}';

with i as (
  insert into public.bills (restaurant_id, table_id, total)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          '7a000000-0000-4000-8000-000000000001', 80.00)
  returning 1
)
select is(
  (select count(*) from i),
  1::bigint,
  'caixaA abre conta em A (01:556)'
);

select is(
  (select count(*) from public.bills
    where id = 'b1000000-0000-4000-8000-00000000000a'),
  1::bigint,
  'caixaA lê a conta de A'
);

with u as (
  update public.bills set total = 1.00
   where id = 'b1000000-0000-4000-8000-00000000000a'
  returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'caixaA não atualiza conta (update é só dono/gerente, 01:561)'
);

select is(
  (select count(*) from public.payment_transactions
    where id = '99000000-0000-4000-8000-00000000000a'),
  1::bigint,
  'caixaA lê a transação de A (14:238)'
);

select throws_ok(
  $i$insert into public.payment_transactions (restaurant_id, table_id, method, amount)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          '7a000000-0000-4000-8000-000000000001', 'pix', 10.00)$i$,
  '42501',
  null,
  'authenticated não escreve payment_transactions (só service_role)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- cozinhaA: fora do array dono/gerente/caixa → não abre conta
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

select throws_ok(
  $i$insert into public.bills (restaurant_id, table_id, total)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          '7a000000-0000-4000-8000-000000000001', 10.00)$i$,
  '42501',
  null,
  'cozinhaA não abre conta em A (01:556)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- donoB: nenhuma leitura das contas/transações de A
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select is(
  (select count(*) from public.bills
    where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint,
  'donoB não lê as contas de A'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- gerenteA: atualiza conta (positivo do caminho update)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

with u as (
  update public.bills set total = 130.00
   where id = 'b1000000-0000-4000-8000-00000000000a'
  returning 1
)
select is(
  (select count(*) from u),
  1::bigint,
  'gerenteA atualiza a conta de A'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- outsider: sem leitura das transações de A
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}';

select is(
  (select count(*) from public.payment_transactions
    where id = '99000000-0000-4000-8000-00000000000a'),
  0::bigint,
  'outsider não lê payment_transactions de A'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- anon: NÃO lê transações de mesa ativa — a política QR de leitura
-- (14:1054-1059) foi removida pela migração 20 (auditoria 2026-10-29,
-- item D-6). O aparelho do cliente confirma pagamento pela RPC
-- private.table_bill com o qr_secret da própria mesa.
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (select count(*) from public.payment_transactions
    where id = '99000000-0000-4000-8000-00000000000a'),
  0::bigint,
  'anon não lê transações direto — leitura da mesa via RPC (migração 20)'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
