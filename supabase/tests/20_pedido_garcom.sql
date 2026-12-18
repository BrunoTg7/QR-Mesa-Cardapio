-- 20_pedido_garcom.sql — pedido pelo garçom + gate de plano (Fase 2;
-- migração 30_pedido_garcom.sql).
--
-- O que valida:
--   1. o check do role aceita 'garcom' (o seed acima já provou) e ainda
--      recusa um valor fora da lista (23514);
--   2-5. garçom cria pedido no Profissional (membro, sem PIN), created_by
--        grava o próprio uid e o retry com a MESMA request_id devolve o
--        pedido já criado sem duplicar;
--   6-7. dono de loja Básica leva plan_required e NENHUM pedido é criado;
--   8. garçom em loja Básica também é recusado;
--   9-11. cliente do QR (não-membro) continua livre na Básica; a request_id
--        é única POR LOJA (a mesma chave usada em P vale em B); pedido do QR
--        fica com created_by nulo;
--  12-24. o garçom NÃO alcança: PIN da mesa (ler/regenerar), sugestões do
--        cardápio, equipe, identidade da loja, conta/botoeira e o
--        diretório de e-mails — e ALCANÇA o que é dele: status no KDS,
--        pedidos e mesas da própria loja;
--  25. regressão: os papéis antigos (cozinha) seguem lendo o PIN exatamente
--        como antes (zero regressão do array da policy).
--
-- Seed como superusuário; impersonação via set local role + jwt claims
-- (mesmo molde do 15_seguranca_plano.sql).
begin;
create extension if not exists pgtap;

select plan(25);

-- ---------------------------------------------------------------
-- Seed (superusuário; trigger handle_new_user cria os profiles)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d2000000-0000-4000-8000-000000000001', 'donop20@teste.local'),
  ('d2000000-0000-4000-8000-000000000002', 'garcomp20@teste.local'),
  ('d2000000-0000-4000-8000-000000000003', 'donob20@teste.local'),
  ('d2000000-0000-4000-8000-000000000004', 'garcomb20@teste.local'),
  ('d2000000-0000-4000-8000-000000000005', 'cozinhap20@teste.local');

-- P = Profissional (pedido de equipe vale); B = Básico (gate recusa)
insert into public.restaurants (id, owner_id, name, slug, plan) values
  ('a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2000000-0000-4000-8000-000000000001',
   'Loja P 20', 'teste-garcom-20-p', 'profissional'),
  ('b2000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd2000000-0000-4000-8000-000000000003',
   'Loja B 20', 'teste-garcom-20-b', 'basico');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2000000-0000-4000-8000-000000000001', 'dono'),
  ('a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2000000-0000-4000-8000-000000000002', 'garcom'),
  ('a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2000000-0000-4000-8000-000000000005', 'cozinha'),
  ('b2000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd2000000-0000-4000-8000-000000000003', 'dono'),
  ('b2000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd2000000-0000-4000-8000-000000000004', 'garcom');

-- P1 = mesa com PIN (QR); P2 = mesa sem PIN (testa INSERT de PIN sem
-- colidir com a PK table_id); B1 = mesa da loja Básica
insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7a200000-0000-4000-8000-000000000001', 'a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true),
  ('7a200000-0000-4000-8000-000000000002', 'a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 2, true),
  ('7b200000-0000-4000-8000-000000000001', 'b2000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 1, true);

insert into public.categories (id, restaurant_id, name) values
  ('ca200000-0000-4000-8000-00000000000a', 'a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Executivos'),
  ('cb200000-0000-4000-8000-00000000000b', 'b2000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'Executivos');

insert into public.products (id, restaurant_id, category_id, name, price, available) values
  ('9a200000-0000-4000-8000-00000000000a', 'a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca200000-0000-4000-8000-00000000000a', 'Prato P', 45.90, true),
  ('9a200000-0000-4000-8000-00000000000b', 'a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca200000-0000-4000-8000-00000000000a', 'Refrigerante', 8.00, true),
  ('9b200000-0000-4000-8000-00000000000b', 'b2000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   'cb200000-0000-4000-8000-00000000000b', 'Prato B', 39.90, true);

-- PIN das mesas (mesmo molde do 17:40)
insert into public.table_pins (table_id, pin_code) values
  ('7a200000-0000-4000-8000-000000000001', '1234'),
  ('7b200000-0000-4000-8000-000000000001', '1234');

-- Sugestão do cardápio em P (o garçom vai tentar mexer nela)
insert into public.product_suggestions (restaurant_id, product_id, suggested_id, position) values
  ('a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '9a200000-0000-4000-8000-00000000000a',
   '9a200000-0000-4000-8000-00000000000b', 0);

-- ---------------------------------------------------------------
-- 1. check do role: 'garcom' passou no seed; 'Jedi' continua fora
--    (superusuário: sem RLS no meio, o 23514 é determinístico)
-- ---------------------------------------------------------------
select throws_ok(
  $q$insert into public.restaurant_members (restaurant_id, user_id, role)
       values ('a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
               'd2000000-0000-4000-8000-000000000003', 'Jedi')$q$,
  '23514',
  null,
  'role fora da lista continua recusado (check com 5 valores)'
);

-- ---------------------------------------------------------------
-- 2-5. garçom cria pedido no Profissional + idempotência
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d2000000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (private.create_order(
     '7a200000-0000-4000-8000-000000000001', 'Mesa 1', null,
     '[{"product_id":"9a200000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     null, false, 'a2000020-0000-4000-8000-000000000001') ->> 'ok'),
  'true',
  'garçom cria pedido no Profissional (membro, sem PIN)'
);

select is(
  (select created_by from public.orders
    where restaurant_id = 'a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and request_id = 'a2000020-0000-4000-8000-000000000001'),
  'd2000000-0000-4000-8000-000000000002'::uuid,
  'created_by grava quem lançou o pedido'
);

select is(
  (private.create_order(
     '7a200000-0000-4000-8000-000000000001', 'Mesa 1', null,
     '[{"product_id":"9a200000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     null, false, 'a2000020-0000-4000-8000-000000000001') ->> 'duplicate'),
  'true',
  'retry com a mesma request_id devolve o pedido já criado'
);

select is(
  (select count(*) from public.orders
    where restaurant_id = 'a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and request_id = 'a2000020-0000-4000-8000-000000000001'),
  1::bigint,
  'o retry não criou um segundo pedido'
);

-- ---------------------------------------------------------------
-- 6-7. gate: dono de loja Básica leva plan_required e nada é criado
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d2000000-0000-4000-8000-000000000003","role":"authenticated"}';

select is(
  (private.create_order(
     '7b200000-0000-4000-8000-000000000001', 'Mesa 1', null,
     '[{"product_id":"9b200000-0000-4000-8000-00000000000b","quantity":1}]'::jsonb,
     null, false) ->> 'error'),
  'plan_required',
  'pedido de equipe no Básico é recusado (gate da 30)'
);

select is(
  (select count(*) from public.orders
    where table_id = '7b200000-0000-4000-8000-000000000001'),
  0::bigint,
  'a recusa do gate não criou pedido'
);

-- ---------------------------------------------------------------
-- 8. garçom em loja Básica também é recusado
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d2000000-0000-4000-8000-000000000004","role":"authenticated"}';

select is(
  (private.create_order(
     '7b200000-0000-4000-8000-000000000001', 'Mesa 1', null,
     '[{"product_id":"9b200000-0000-4000-8000-00000000000b","quantity":1}]'::jsonb,
     null, false) ->> 'error'),
  'plan_required',
  'garçom em loja Básica também é recusado'
);

-- ---------------------------------------------------------------
-- 9. QR (não-membro) segue livre na Básica
-- ---------------------------------------------------------------
reset role;
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.create_order(
     '7b200000-0000-4000-8000-000000000001', 'Cliente QR', null,
     '[{"product_id":"9b200000-0000-4000-8000-00000000000b","quantity":1}]'::jsonb,
     '1234', false, 'a2000020-0000-4000-8000-000000000001') ->> 'ok'),
  'true',
  'cliente do QR pede normalmente na loja Básica (o gate é só de equipe)'
);

-- ---------------------------------------------------------------
-- 10-11. a request_id é única POR LOJA (a mesma chave de P vale em B) e o
--        pedido do QR fica com created_by nulo. Rodam como superusuário:
--        anon não tem SELECT direto em orders (01:489 — o QR lê a própria
--        mesa só pela RPC table_orders), então não enxergaria as 2 linhas.
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

select is(
  (select count(*) from public.orders
    where request_id = 'a2000020-0000-4000-8000-000000000001'),
  2::bigint,
  'request_id é única POR LOJA: P e B podem usar a mesma chave'
);

select is(
  (select created_by is null from public.orders
    where restaurant_id = 'b2000000-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
      and request_id = 'a2000020-0000-4000-8000-000000000001'),
  true,
  'pedido do QR não registra equipe (created_by nulo)'
);

-- ---------------------------------------------------------------
-- 12-24. o garçom não alcança segredo/gestão/financeiro e alcança
--        o que é dele (KDS, pedidos e mesas)
-- ---------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d2000000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select count(*) from public.table_pins),
  0::bigint,
  'garçom não lê PIN da mesa (segredo)'
);

select throws_ok(
  $q$insert into public.table_pins (table_id, pin_code)
       values ('7a200000-0000-4000-8000-000000000002', '9999')$q$,
  '42501',
  null,
  'garçom não regenera PIN (segredo)'
);

with u as (
  update public.table_pins set pin_code = '0000'
   where table_id = '7a200000-0000-4000-8000-000000000001'
   returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'garçom não atualiza PIN'
);

select throws_ok(
  $q$insert into public.product_suggestions (restaurant_id, product_id, suggested_id)
       values ('a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
               '9a200000-0000-4000-8000-00000000000b',
               '9a200000-0000-4000-8000-00000000000a')$q$,
  '42501',
  null,
  'garçom não escreve sugestão no cardápio'
);

with u as (
  update public.product_suggestions set position = 5
   returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'garçom não atualiza sugestão do cardápio'
);

select throws_ok(
  $q$insert into public.restaurant_members (restaurant_id, user_id, role)
       values ('a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
               'd2000000-0000-4000-8000-000000000003', 'gerente')$q$,
  '42501',
  null,
  'garçom não convida/edita equipe'
);

with u as (
  update public.restaurants set name = 'Loja Hackeada 20'
   where id = 'a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
   returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'garçom não edita a identidade da loja'
);

select throws_ok(
  $q$insert into public.bills (restaurant_id, table_id, total)
       values ('a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
               '7a200000-0000-4000-8000-000000000001', 10.00)$q$,
  '42501',
  null,
  'garçom não abre conta (financeiro é dono/gerente/caixa)'
);

select is(
  (private.cancel_open_bill('7a200000-0000-4000-8000-000000000001') ->> 'error'),
  'forbidden',
  'garçom não mexe em conta aberta (staff = dono/gerente/caixa)'
);

with u as (
  update public.orders set status = 'preparing'
   where restaurant_id = 'a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
   returning 1
)
select is(
  (select count(*) from u),
  1::bigint,
  'garçom atualiza status no KDS (o que é dele)'
);

select ok(
  (select count(*) > 0 from public.orders
    where restaurant_id = 'a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  'garçom lê os pedidos da própria loja'
);

select ok(
  (select count(*) > 0 from public.restaurant_tables
    where restaurant_id = 'a2000000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  'garçom lê as mesas da própria loja'
);

select is(
  (select count(*) from private.find_profile_by_email('donop20@teste.local')),
  0::bigint,
  'garçom não usa o diretório de e-mails (convite é dono/gerente)'
);

-- ---------------------------------------------------------------
-- 25. regressão: papéis antigos seguem iguais (cozinha lê o PIN)
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d2000000-0000-4000-8000-000000000005","role":"authenticated"}';

select is(
  (select count(*) from public.table_pins),
  1::bigint,
  'cozinha segue lendo o PIN da própria loja (zero regressão)'
);

reset role;
set local request.jwt.claims to '';

select finish();
