-- 04_orders.sql — isolamento de pedidos (spec §4, linha 4).
-- Policies: 01_schema.sql:489-515 + D15 (11:175 revoga insert direto:
--   anon E authenticated — só a RPC private.create_order escreve).
--   select = só membro (migração 20: o QR do cliente lê a própria mesa
--            pela RPC private.table_orders com o qr_secret)
--   update = só membro (cozinha/caixa)
--   RPC    = gate de sessão/PIN (11:276-283) e catálogo por tenant (S11)
begin;
create extension if not exists pgtap;

select plan(10);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'donoa04@teste.local'),
  ('22222222-2222-4222-8222-222222222222', 'donob04@teste.local'),
  ('44444444-4444-4444-8444-444444444444', 'cozinhaa04@teste.local'),
  ('66666666-6666-4666-8666-666666666666', 'outsider04@teste.local');

-- Lojas Profissional de propósito (migração 30): o pedido de EQUIPE (membro,
-- via create_order) só existe no Profissional. Aqui o teste é de isolamento
-- entre tenants, não de plano — numa Básica o gate devolveria plan_required
-- antes de chegar ao que este arquivo valida.
insert into public.restaurants (id, owner_id, name, slug, plan) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111',
   'Restaurante A', 'teste-rls-a-04', 'profissional'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222',
   'Restaurante B', 'teste-rls-b-04', 'profissional');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'dono'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '44444444-4444-4444-8444-444444444444', 'cozinha');

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7a000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true),
  ('7a000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 2, false),
  ('7b000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 1, true),
  ('7b000000-0000-4000-8000-000000000002', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 2, false);

insert into public.categories (id, restaurant_id, name) values
  ('ca000000-0000-4000-8000-00000000000a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Categoria A'),
  ('cb000000-0000-4000-8000-00000000000b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'Categoria B');

insert into public.products (id, restaurant_id, category_id, name, price, available) values
  ('9a000000-0000-4000-8000-00000000000a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca000000-0000-4000-8000-00000000000a', 'Prato A', 45.90, true),
  ('9b000000-0000-4000-8000-00000000000b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   'cb000000-0000-4000-8000-00000000000b', 'Prato B', 39.90, true);

insert into public.orders (id, restaurant_id, table_id, customer_name) values
  ('04000000-0000-4000-8000-0000000000a1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a000000-0000-4000-8000-000000000001', 'Cliente A mesa ativa'),
  ('04000000-0000-4000-8000-0000000000a2', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a000000-0000-4000-8000-000000000002', 'Cliente A mesa inativa'),
  ('04000000-0000-4000-8000-0000000000b1', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   '7b000000-0000-4000-8000-000000000002', 'Cliente B mesa inativa');

-- ---------------------------------------------------------------
-- D15: insert direto revogado para anon e authenticated (11:175-176)
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select throws_ok(
  $i$insert into public.orders (restaurant_id, table_id, customer_name)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          '7a000000-0000-4000-8000-000000000001', 'Hack')$i$,
  '42501',
  null,
  'anon não insere pedido direto — só a RPC (11:175)'
);

reset role;
set local request.jwt.claims to '';

set local role authenticated;
set local request.jwt.claims to '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

select throws_ok(
  $i$insert into public.orders (restaurant_id, table_id, customer_name)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          '7a000000-0000-4000-8000-000000000001', 'Hack')$i$,
  '42501',
  null,
  'authenticated não insere pedido direto — só a RPC (11:175)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- anon (cliente do QR): NÃO lê pedidos direto — nem da mesa ativa.
-- A leitura do aparelho virou a RPC private.table_orders com o
-- qr_secret (migração 20 / auditoria 2026-10-29, item D-6).
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (select count(*) from public.orders
    where id = '04000000-0000-4000-8000-0000000000a1'),
  0::bigint,
  'anon não lê pedido direto, nem de mesa ativa (leitura via RPC, migração 20)'
);

select is(
  (select count(*) from public.orders
    where id = '04000000-0000-4000-8000-0000000000a2'),
  0::bigint,
  'anon não vê pedido de mesa inativa'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- donoA: não enxerga o pedido da mesa inativa de B (outro tenant)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (select count(*) from public.orders
    where id = '04000000-0000-4000-8000-0000000000b1'),
  0::bigint,
  'donoA não lê pedido da mesa inativa de B'
);

with u as (
  update public.orders set status = 'preparing'
   where id = '04000000-0000-4000-8000-0000000000b1'
  returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'donoA não atualiza pedido de B (update é só membro, 01:514)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- cozinhaA: membro atualiza status do próprio tenant; outsider não
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

with u as (
  update public.orders set status = 'preparing'
   where id = '04000000-0000-4000-8000-0000000000a1'
  returning 1
)
select is(
  (select count(*) from u),
  1::bigint,
  'cozinhaA atualiza o status do pedido de A'
);

-- RPC: cozinha é membro → pula o PIN, mas o catálogo NÃO aceita produto
-- de outro tenant (S11 — preço/nome sempre do catálogo próprio)
select is(
  (private.create_order(
     '7a000000-0000-4000-8000-000000000001',
     'Cozinha', null,
     '[{"product_id":"9b000000-0000-4000-8000-00000000000b","quantity":1}]'::jsonb,
     null, false) ->> 'error'),
  'invalid_item',
  'RPC rejeita produto de outro tenant no pedido'
);

reset role;
set local request.jwt.claims to '';

set local role authenticated;
set local request.jwt.claims to '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}';

with u as (
  update public.orders set status = 'preparing'
   where id = '04000000-0000-4000-8000-0000000000a1'
  returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'outsider não atualiza pedido de A'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- anon: RPC sem sessão de mesa aberta → gate de PIN (D1)
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.create_order(
     '7a000000-0000-4000-8000-000000000001',
     'Cliente QR', null,
     '[{"product_id":"9a000000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     null, false) ->> 'error'),
  'no_session',
  'RPC exige sessão de mesa (PIN) para não-membro'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
