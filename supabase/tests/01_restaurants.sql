-- 01_restaurants.sql — isolamento do tenant raiz (spec §4, linha 1).
-- Policies testadas: 01_schema.sql:325-351 (select/insert/update/delete).
-- Padrão: transação + impersonação por role/claims; rollback limpa tudo.
begin;
create extension if not exists pgtap;

select plan(9);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'donoa@teste.local'),
  ('22222222-2222-4222-8222-222222222222', 'donob@teste.local'),
  ('33333333-3333-4333-8333-333333333333', 'gerentea@teste.local'),
  ('44444444-4444-4444-8444-444444444444', 'cozinhaa@teste.local'),
  ('55555555-5555-4555-8555-555555555555', 'caixaa@teste.local'),
  ('66666666-6666-4666-8666-666666666666', 'outsider@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111',
   'Restaurante A', 'teste-rls-a-01'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222',
   'Restaurante B', 'teste-rls-b-01');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'dono'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '33333333-3333-4333-8333-333333333333', 'gerente'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '44444444-4444-4444-8444-444444444444', 'cozinha'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '55555555-5555-4555-8555-555555555555', 'caixa'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222', 'dono');

-- ---------------------------------------------------------------
-- donoA: vê exatamente o próprio restaurante (01:327 owner_id = auth.uid())
-- (string_agg: compara o conjunto EXATO visível, imune a 0/1/N linhas)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (select string_agg(id::text, ',' order by id) from public.restaurants),
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'donoA lê exatamente o próprio restaurante'
);

reset role;
set local request.jwt.claims to '';

-- 01:327 — gerente é membro e enxerga a loja (positivo do caminho member)
set local role authenticated;
set local request.jwt.claims to '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select is(
  (select string_agg(id::text, ',' order by id) from public.restaurants),
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'gerenteA lê a própria loja via is_member'
);

reset role;
set local request.jwt.claims to '';

-- volta ao dono para os testes de escrita do dono (caminho owner_id)
set local role authenticated;
set local request.jwt.claims to '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

-- 01:335-346 — update em B (outro tenant) não afeta linha alguma
with u as (
     update public.restaurants set name = 'hackeado'
      where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
     returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'donoA não atualiza o restaurante B'
);

-- update na própria loja: 1 linha (positivo)
with u as (
     update public.restaurants set city = 'Cidade Teste'
      where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
     returning 1
)
select is(
  (select count(*) from u),
  1::bigint,
  'donoA atualiza o próprio restaurante'
);

-- 01:349-351 — delete só do próprio (owner_id); B permanece intocado
with u as (
     delete from public.restaurants
      where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
     returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'donoA não deleta o restaurante B'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- donoB: zero visibilidade sobre A (01:327 não casa)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select is(
  (select count(*) from public.restaurants
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint,
  'donoB não lê o restaurante de A'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- outsider (authenticated sem vínculo): não vê restaurante algum
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}';

select is(
  (select count(*) from public.restaurants),
  0::bigint,
  'outsider não lê restaurante de ninguém'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- anon: sem GRANT nesta tabela (01:596 é to authenticated) → 42501
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select throws_ok(
  'select id from public.restaurants',
  '42501',
  null,
  'anon sem grant em restaurants (42501)'
);

select throws_ok(
  $insert$insert into public.restaurants (name, slug) values ('X', 'fantasma-01')$insert$,
  '42501',
  null,
  'anon não insere restaurante (42501)'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
