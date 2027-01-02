-- 07_pagamento_config.sql - isolamento da config de pagamento (spec §4, linha 7).
-- Policies/grants: 14_pagamentos_checkout.sql:65-92.
--   select: membro OU existe mesa ativa do restaurante (PWA gera Pix - D9/D20)
--   update: só dono/gerente (caixa/cozinha NÃO mexem na chave Pix)
-- Seed especial: B SEM mesa ativa → borda do exists() da policy.
begin;
create extension if not exists pgtap;

select plan(7);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'donoa07@teste.local'),
  ('22222222-2222-4222-8222-222222222222', 'donob07@teste.local'),
  ('33333333-3333-4333-8333-333333333333', 'gerentea07@teste.local'),
  ('44444444-4444-4444-8444-444444444444', 'cozinhaa07@teste.local'),
  ('55555555-5555-4555-8555-555555555555', 'caixaa07@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111',
   'Restaurante A', 'teste-rls-a-07'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222',
   'Restaurante B', 'teste-rls-b-07');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'dono'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '33333333-3333-4333-8333-333333333333', 'gerente'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '44444444-4444-4444-8444-444444444444', 'cozinha'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '55555555-5555-4555-8555-555555555555', 'caixa'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222', 'dono');

-- A: mesa ativa (condição do exists); B: SEM mesa ativa (borda da policy)
insert into public.restaurant_tables (restaurant_id, number, active) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 1, false);

insert into public.restaurant_payment_configs (
  restaurant_id, static_pix_key, static_pix_holder, static_pix_city
) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'chave-pix-a', 'Rest A Ltda', 'Cidade A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'chave-pix-b', 'Rest B Ltda', 'Cidade B');

-- ---------------------------------------------------------------
-- anon: lê a config de A (mesa ativa) e NÃO a de B (sem mesa ativa)
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (select static_pix_key from public.restaurant_payment_configs
    where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  'chave-pix-a',
  'anon lê a chave Pix de A (mesa ativa - PWA gera o QR, D9/D20)'
);

select is(
  (select static_pix_key from public.restaurant_payment_configs
    where restaurant_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'),
  null::text,
  'anon não lê a config de B (sem mesa ativa e sem vínculo)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- donoA e gerenteA atualizam (14:85 dono/gerente) - comportamento atual,
-- inclusive o P0 de auditoria: gerente TROCA a chave Pix sem registro.
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

with u as (
     update public.restaurant_payment_configs set static_pix_key = 'chave-pix-a-2'
      where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
     returning 1
)
select is(
  (select count(*) from u),
  1::bigint,
  'donoA atualiza a chave Pix da própria loja'
);

reset role;
set local request.jwt.claims to '';

set local role authenticated;
set local request.jwt.claims to '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

with u as (
     update public.restaurant_payment_configs set static_pix_key = 'chave-pix-a-3'
      where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
     returning 1
)
select is(
  (select count(*) from u),
  1::bigint,
  'gerenteA atualiza a chave Pix (comportamento atual documentado)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- caixaA e cozinhaA: fora do array dono/gerente → 0 linhas
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}';

with u as (
     update public.restaurant_payment_configs set static_pix_key = 'hack-caixa'
      where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
     returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'caixaA não altera a chave Pix (14:85)'
);

reset role;
set local request.jwt.claims to '';

set local role authenticated;
set local request.jwt.claims to '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

with u as (
     update public.restaurant_payment_configs set static_pix_key = 'hack-cozinha'
      where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
     returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'cozinhaA não altera a chave Pix (14:85)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- donoB: não escreve em A
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

with u as (
     update public.restaurant_payment_configs set static_pix_key = 'hack-b'
      where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
     returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'donoB não altera a chave Pix de A'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
