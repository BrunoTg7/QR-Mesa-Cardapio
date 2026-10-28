-- 03_cardapio.sql — isolamento de categorias e produtos (spec §4, linha 3).
-- Policies: 01_schema.sql:418-458.
--   categories select = using (true) (público, anon incluído)
--   products select    = available = true OR is_member (público vê só disponível)
--   escrita            = dono/gerente (cozinha entra pelo array e é negada)
begin;
create extension if not exists pgtap;

select plan(8);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'donoa03@teste.local'),
  ('22222222-2222-4222-8222-222222222222', 'donob03@teste.local'),
  ('33333333-3333-4333-8333-333333333333', 'gerentea03@teste.local'),
  ('44444444-4444-4444-8444-444444444444', 'cozinhaa03@teste.local'),
  ('66666666-6666-4666-8666-666666666666', 'outsider03@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111',
   'Restaurante A', 'teste-rls-a-03'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222',
   'Restaurante B', 'teste-rls-b-03');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'dono'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '33333333-3333-4333-8333-333333333333', 'gerente'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '44444444-4444-4444-8444-444444444444', 'cozinha'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222', 'dono');

insert into public.categories (id, restaurant_id, name) values
  ('ca000000-0000-4000-8000-00000000000a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Categoria A'),
  ('cb000000-0000-4000-8000-00000000000b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'Categoria B');

insert into public.products (id, restaurant_id, category_id, name, price, available) values
  ('9a000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca000000-0000-4000-8000-00000000000a', 'Prato Disponivel', 45.90, true),
  ('9a000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca000000-0000-4000-8000-00000000000a', 'Prato Esgotado', 39.90, false),
  ('9b000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   'cb000000-0000-4000-8000-00000000000b', 'Prato Esgotado B', 29.90, false);

-- ---------------------------------------------------------------
-- anon: categorias são públicas (01:420 using true); produtos filtram available
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (select count(*) from public.categories),
  2::bigint,
  'anon lê categorias de A e de B (menu é público)'
);

select is(
  (select count(*) from public.products),
  1::bigint,
  'anon vê só o produto disponível (indicados ficam ocultos)'
);

select is(
  (select count(*) from public.products
    where id = '9a000000-0000-4000-8000-000000000002'),
  0::bigint,
  'anon não lê o produto esgotado de A (01:442)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- donoA: membro vê o catálogo inteiro (inclusive esgotado)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (select count(*) from public.products
    where id = '9a000000-0000-4000-8000-000000000002'),
  1::bigint,
  'donoA lê o produto esgotado do próprio catálogo'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- outsider: sem vínculo → continua sem ver o esgotado (só available)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}';

select is(
  (select count(*) from public.products
    where id = '9a000000-0000-4000-8000-000000000002'),
  0::bigint,
  'outsider não lê o produto esgotado de A'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- cozinhaA: escrita é dono/gerente (01:425) → 42501
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

select throws_ok(
  $i$insert into public.categories (restaurant_id, name)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Categoria Hacked')$i$,
  '42501',
  null,
  'cozinhaA não insere categoria em A (01:425)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- gerenteA: insere categoria (positivo)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

with i as (
  insert into public.categories (restaurant_id, name)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Categoria Gerente')
  returning 1
)
select is(
  (select count(*) from i),
  1::bigint,
  'gerenteA insere categoria em A'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- donoB: não escreve em produtos de A (01:452)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

with u as (
  update public.products set price = 1.00
   where id = '9a000000-0000-4000-8000-000000000001'
  returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'donoB não atualiza produto de A'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
