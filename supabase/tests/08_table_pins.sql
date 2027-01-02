-- 08_table_pins.sql - isolamento dos PINs de mesa (spec §4, linha 8).
-- Policies/grants: 11_seguranca_comanda.sql:134-157.
--   select/write: membro do restaurante DA MESA (qualquer papel - D12)
--   anon: revoke all (11:156) → o PIN não vaza nem por coluna
begin;
create extension if not exists pgtap;

select plan(6);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'donoa08@teste.local'),
  ('22222222-2222-4222-8222-222222222222', 'donob08@teste.local'),
  ('44444444-4444-4444-8444-444444444444', 'cozinhaa08@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111',
   'Restaurante A', 'teste-rls-a-08'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222',
   'Restaurante B', 'teste-rls-b-08');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'dono'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '44444444-4444-4444-8444-444444444444', 'cozinha'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222', 'dono');

-- Sessão aberta na mesa 1 de A (linha em table_pins = sessão ativa)
insert into public.restaurant_tables (restaurant_id, number, active) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 1, true);

insert into public.table_pins (table_id, pin_code)
select id, '1234'
  from public.restaurant_tables
 where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and number = 1;

-- ---------------------------------------------------------------
-- donoA: lê o PIN da própria mesa
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (select count(*) from public.table_pins),
  1::bigint,
  'donoA lê o PIN da mesa do próprio restaurante'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- cozinhaA: qualquer papel membro lê (11:139 - D12 equipe)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

select is(
  (select count(*) from public.table_pins),
  1::bigint,
  'cozinhaA lê o PIN (membro de qualquer papel)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- donoB: zero visibilidade sobre as mesas de A; não escreve em A
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select is(
  (select count(*) from public.table_pins),
  0::bigint,
  'donoB não lê os PINs das mesas de A'
);

with u as (
     update public.table_pins set pin_code = '9999'
      where table_id in (
        select t.id from public.restaurant_tables t
         where t.restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1')
     returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'donoB não regenera o PIN de mesa de A'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- donoA: regenera o próprio PIN (positivo do caminho write)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

with u as (
     update public.table_pins set pin_code = '4321'
      where table_id in (
        select t.id from public.restaurant_tables t
         where t.restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1')
     returning 1
)
select is(
  (select count(*) from u),
  1::bigint,
  'donoA regenera o PIN da própria mesa'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- anon: revoke all (11:156) → nem leitura do PIN
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select throws_ok(
  'select pin_code from public.table_pins',
  '42501',
  null,
  'anon não lê PIN de mesa (11:156)'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
