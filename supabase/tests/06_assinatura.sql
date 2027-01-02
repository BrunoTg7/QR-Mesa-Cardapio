-- 06_assinatura.sql - isolamento do histórico de assinatura (spec §4, linha 6).
-- Policies/grants: 15_plano_checkout.sql:65-72.
--   select: SÓ private.is_owner(restaurant_id) - gerente/_Manager não vê.
--   escrita: nenhum policy + revoke → só service_role (webhook/checkout).
begin;
create extension if not exists pgtap;

select plan(5);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'donoa06@teste.local'),
  ('22222222-2222-4222-8222-222222222222', 'donob06@teste.local'),
  ('33333333-3333-4333-8333-333333333333', 'gerentea06@teste.local'),
  ('44444444-4444-4444-8444-444444444444', 'cozinhaa06@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111',
   'Restaurante A', 'teste-rls-a-06'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222',
   'Restaurante B', 'teste-rls-b-06');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'dono'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '33333333-3333-4333-8333-333333333333', 'gerente'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '44444444-4444-4444-8444-444444444444', 'cozinha'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222', 'dono');

insert into public.subscription_payments (restaurant_id, plan, amount, mp_preapproval_id)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'basico', 49.90, 'teste-mp-preapp-06');

-- ---------------------------------------------------------------
-- donoA: is_owner(A) → lê a própria cobrança (15:68)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (select count(*) from public.subscription_payments),
  1::bigint,
  'donoA lê as cobranças da própria assinatura'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- donoB: outra tenant → 0 linhas
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select is(
  (select count(*) from public.subscription_payments
    where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint,
  'donoB não lê a assinatura de A'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- gerenteA (/_Manager): leitura é SÓ dono (15:68 is_owner) - não vê
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select is(
  (select count(*) from public.subscription_payments),
  0::bigint,
  'gerenteA não lê a assinatura (leitura é só do dono)'
);

-- escrita revogada para authenticated inteiro (15:71) → 42501 no insert
select throws_ok(
  $i$insert into public.subscription_payments (restaurant_id, plan, amount)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'profissional', 89.90)$i$,
  '42501',
  null,
  'authenticated não escreve em subscription_payments (15:71)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- anon: revoke all (15:70) → nem leitura
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select throws_ok(
  'select id from public.subscription_payments',
  '42501',
  null,
  'anon sem acesso a subscription_payments (15:70)'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
