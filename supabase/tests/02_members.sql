-- 02_members.sql — isolamento da equipe do tenant (spec §4, linha 2).
-- Policies testadas: 01_schema.sql:370-392.
--   select:  user_id = auth.uid() OR is_owner(restaurant_id)
--            OR is_member(restaurant_id, ['dono','gerente'])
--   escrita: SÓ is_owner (gerente NÃO gerencia equipe — design atual)
begin;
create extension if not exists pgtap;

select plan(7);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'donoa02@teste.local'),
  ('22222222-2222-4222-8222-222222222222', 'donob02@teste.local'),
  ('33333333-3333-4333-8333-333333333333', 'gerentea02@teste.local'),
  ('44444444-4444-4444-8444-444444444444', 'cozinhaa02@teste.local'),
  ('55555555-5555-4555-8555-555555555555', 'caixaa02@teste.local'),
  ('66666666-6666-4666-8666-666666666666', 'outsider02@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111',
   'Restaurante A', 'teste-rls-a-02'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222',
   'Restaurante B', 'teste-rls-b-02');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'dono'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '33333333-3333-4333-8333-333333333333', 'gerente'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '44444444-4444-4444-8444-444444444444', 'cozinha'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '55555555-5555-4555-8555-555555555555', 'caixa'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222', 'dono');

-- ---------------------------------------------------------------
-- donoA: is_owner(A) → vê as 4 linhas de A e nenhuma de B
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (select count(*) from public.restaurant_members),
  4::bigint,
  'donoA lê a equipe inteira de A (4 membros)'
);

-- 01:386-388 — escrita é só dono: donoA troca o papel de um membro.
-- (alvo = caixaA: a fixture não pode promover a cozinhaA, que é o alvo do
-- teste de isolamento de leitura logo abaixo)
with u as (
     update public.restaurant_members set role = 'gerente'
      where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
        and user_id = '55555555-5555-4555-8555-555555555555'
     returning 1
)
select is(
  (select count(*) from u),
  1::bigint,
  'donoA atualiza o papel de um membro da equipe'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- gerenteA: membro dono/gerente → lê a equipe, mas NÃO escreve (01:386)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select is(
  (select count(*) from public.restaurant_members),
  4::bigint,
  'gerenteA lê a equipe de A'
);

with u as (
     update public.restaurant_members set role = 'caixa'
      where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
        and user_id = '44444444-4444-4444-8444-444444444444'
     returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'gerenteA não altera papel de membro (escrita é só dono)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- cozinhaA: user_id = auth.uid() → apenas a própria entrada (01:373)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

select is(
  (select string_agg(user_id::text, ',' order by user_id) from public.restaurant_members),
  '44444444-4444-4444-8444-444444444444',
  'cozinhaA vê apenas a própria entrada na equipe'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- donoB: zero visibilidade sobre a equipe de A; não escreve em A
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select is(
  (select count(*) from public.restaurant_members
    where restaurant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint,
  'donoB não lê a equipe de A'
);

select throws_ok(
  $i$insert into public.restaurant_members (restaurant_id, user_id, role)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          '66666666-6666-4666-8666-666666666666', 'caixa')$i$,
  '42501',
  null,
  'donoB não adiciona membro na equipe de A (42501)'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
