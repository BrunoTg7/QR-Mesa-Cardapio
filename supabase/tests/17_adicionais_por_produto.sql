-- 17_adicionais_por_produto.sql — adicionais por produto (Fase 1, item 1;
-- migração 27_adicionais_por_produto.sql).
--
-- O que valida:
--   RLS do catálogo (product_extras):
--     1. dono insere;
--     2. gerente atualiza preço (6.00 → 7.00);
--     3. cozinha não atualiza (0 linhas);
--     4. cozinha não exclui (0 linhas);
--     5. dono de outra loja não atualiza (0 linhas);
--     6. dono de outra loja não exclui (0 linhas);
--   RLS dos vínculos (product_extra_links):
--     7. dono liga produto ↔ adicional da própria loja;
--     8. vínculo cross-tenant (produto A + adicional de B) → 42501;
--     9. cozinha não insere vínculo → 42501;
--    10. dono de outra loja não exclui vínculo alheio (0 linhas);
--    11. anon (QR) lê os vínculos (select público);
--   create_order:
--    12. extra VINCULADO é aceito mesmo com preço falso no payload;
--    13. grava o preço do catálogo (7.00, não 99.99);
--    14. grava o nome do catálogo;
--    15. extra da loja SEM vínculo ao produto → invalid_item;
--    16. extra de OUTRA loja → invalid_item;
--    17. extra indisponível → invalid_item;
--    18. nenhuma das recusas criou pedido;
--    19. avulso da equipe (sem product_id) segue aceitando extra da loja;
--    20. cliente QR (não-membro) mandando extra sem extra_id → invalid_item;
--   Histórico:
--    21. excluir o adicional mantém o pedido antigo com nome, preço e
--        extra_id nulo (on delete set null — 01:132).
begin;
create extension if not exists pgtap;

select plan(21);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d1700000-0000-4000-8000-000000000001', 'donoa17@teste.local'),
  ('d1700000-0000-4000-8000-000000000002', 'donob17@teste.local'),
  ('d1700000-0000-4000-8000-000000000003', 'gerentea17@teste.local'),
  ('d1700000-0000-4000-8000-000000000004', 'cozinhaa17@teste.local');

-- Loja A Profissional de propósito (migração 30): todos os create_order de
-- membro aqui miram a A (única com mesa) — o gate de plano (só Profissional)
-- não é o objeto deste teste. A B (padrão Básico) não recebe pedido de equipe.
insert into public.restaurants (id, owner_id, name, slug, plan) values
  ('a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1700000-0000-4000-8000-000000000001',
   'Loja A 17', 'teste-extras-17', 'profissional'),
  ('a1700000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd1700000-0000-4000-8000-000000000002',
   'Loja B 17', 'teste-extras-b-17', 'basico');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1700000-0000-4000-8000-000000000001', 'dono'),
  ('a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1700000-0000-4000-8000-000000000003', 'gerente'),
  ('a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1700000-0000-4000-8000-000000000004', 'cozinha'),
  ('a1700000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd1700000-0000-4000-8000-000000000002', 'dono');

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7a170000-0000-4000-8000-000000000001', 'a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true);

insert into public.categories (id, restaurant_id, name) values
  ('ca170000-0000-4000-8000-00000000000a', 'a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Executivos'),
  ('cb170000-0000-4000-8000-00000000000b', 'a1700000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'Executivos');

insert into public.products (id, restaurant_id, category_id, name, price, available) values
  ('9a170000-0000-4000-8000-00000000000a', 'a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca170000-0000-4000-8000-00000000000a', 'Prato A', 45.90, true),
  ('9b170000-0000-4000-8000-00000000000b', 'a1700000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   'cb170000-0000-4000-8000-00000000000b', 'Prato B', 39.90, true);

-- Bacon (disponível), Queijo (indisponível — teste 17), Bacon B (outra loja)
insert into public.product_extras (id, restaurant_id, name, price, available) values
  ('e1700000-0000-4000-8000-000000000001', 'a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'Bacon', 6.00, true),
  ('e1700000-0000-4000-8000-000000000002', 'a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'Queijo', 4.00, false),
  ('e1700000-0000-4000-8000-000000000003', 'a1700000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   'Bacon B', 5.00, true);

-- Pedido antigo com o snapshot do adicional (histórico não muda — teste 21)
insert into public.orders (id, restaurant_id, table_id, customer_name, created_at) values
  ('04170000-0000-4000-8000-0000000000a1', 'a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a170000-0000-4000-8000-000000000001', 'Cliente antigo', now() - interval '1 day');

insert into public.order_items (id, order_id, product_id, name, unit_price, quantity) values
  ('0d170000-0000-4000-8000-000000000001', '04170000-0000-4000-8000-0000000000a1',
   '9a170000-0000-4000-8000-00000000000a', 'Prato A', 45.90, 1);

insert into public.order_item_extras (order_item_id, extra_id, name, price) values
  ('0d170000-0000-4000-8000-000000000001', 'e1700000-0000-4000-8000-000000000001',
   'Bacon', 6.00);

-- Sessão/PIN da mesa para o cliente do QR (teste 20)
insert into public.table_pins (table_id, pin_code) values
  ('7a170000-0000-4000-8000-000000000001', '1234');

-- ---------------------------------------------------------------
-- 1. donoA insere adicional (id fixo: o teste 15 vai usá-lo)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"d1700000-0000-4000-8000-000000000001","role":"authenticated"}';

with i as (
  insert into public.product_extras (id, restaurant_id, name, price)
  values ('e1700000-0000-4000-8000-000000000004',
          'a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Cheddar', 5.50)
  returning 1
)
select is(
  (select count(*) from i),
  1::bigint,
  'dono insere adicional'
);

-- ---------------------------------------------------------------
-- 7-8. donoA: vínculo próprio ok; cross-tenant recusado
-- ---------------------------------------------------------------
with i as (
  insert into public.product_extra_links (restaurant_id, product_id, extra_id)
  values ('a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          '9a170000-0000-4000-8000-00000000000a',
          'e1700000-0000-4000-8000-000000000001')
  returning 1
)
select is(
  (select count(*) from i),
  1::bigint,
  'dono vincula adicional ao produto da própria loja'
);

select throws_ok(
  $i$insert into public.product_extra_links (restaurant_id, product_id, extra_id)
  values ('a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          '9a170000-0000-4000-8000-00000000000a',
          'e1700000-0000-4000-8000-000000000003')$i$,
  '42501',
  null,
  'vínculo cross-tenant é recusado (produto A + adicional de B)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 2. gerenteA atualiza preço (6.00 → 7.00 — vale para o pedido novo)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"d1700000-0000-4000-8000-000000000003","role":"authenticated"}';

with u as (
  update public.product_extras set price = 7.00
   where id = 'e1700000-0000-4000-8000-000000000001'
  returning 1
)
select is(
  (select count(*) from u),
  1::bigint,
  'gerente atualiza preço do adicional'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 3-4. cozinhaA: não atualiza nem exclui adicional (0 linhas)
-- 9. cozinhaA: não insere vínculo (42501)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"d1700000-0000-4000-8000-000000000004","role":"authenticated"}';

with u as (
  update public.product_extras set price = 1.00
   where id = 'e1700000-0000-4000-8000-000000000001'
  returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'cozinha não atualiza adicional'
);

with d as (
  delete from public.product_extras
   where id = 'e1700000-0000-4000-8000-000000000001'
  returning 1
)
select is(
  (select count(*) from d),
  0::bigint,
  'cozinha não exclui adicional'
);

select throws_ok(
  $i$insert into public.product_extra_links (restaurant_id, product_id, extra_id)
  values ('a1700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          '9a170000-0000-4000-8000-00000000000a',
          'e1700000-0000-4000-8000-000000000002')$i$,
  '42501',
  null,
  'cozinha não insere vínculo (escrita é de dono/gerente)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 5-6. donoB: não mexe no adicional de A (0 linhas)
-- 10. donoB: não exclui o vínculo de A (0 linhas)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"d1700000-0000-4000-8000-000000000002","role":"authenticated"}';

with u as (
  update public.product_extras set price = 1.00
   where id = 'e1700000-0000-4000-8000-000000000001'
  returning 1
)
select is(
  (select count(*) from u),
  0::bigint,
  'dono de outra loja não atualiza adicional de A'
);

with d as (
  delete from public.product_extras
   where id = 'e1700000-0000-4000-8000-000000000001'
  returning 1
)
select is(
  (select count(*) from d),
  0::bigint,
  'dono de outra loja não exclui adicional de A'
);

with d as (
  delete from public.product_extra_links
   where product_id = '9a170000-0000-4000-8000-00000000000a'
     and extra_id = 'e1700000-0000-4000-8000-000000000001'
  returning 1
)
select is(
  (select count(*) from d),
  0::bigint,
  'dono de outra loja não exclui vínculo de A'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 11. anon (QR) lê os vínculos — select público
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (select count(*) from public.product_extra_links),
  1::bigint,
  'anon lê os vínculos (select público, para o QR)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 12-14. cozinhaA (membro, sem PIN): extra vinculado passa e grava
--        nome/preço do catálogo mesmo com preço falso no payload
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"d1700000-0000-4000-8000-000000000004","role":"authenticated"}';

select is(
  (private.create_order(
     '7a170000-0000-4000-8000-000000000001', 'Cliente', null,
     '[{"product_id":"9a170000-0000-4000-8000-00000000000a","quantity":1,"extras":[{"extra_id":"e1700000-0000-4000-8000-000000000001","price":99.99,"name":"Hack"}]}]'::jsonb,
     null, false) ->> 'ok'),
  'true',
  'extra vinculado ao produto é aceito'
);

select is(
  (select oie.price from public.order_item_extras oie
     join public.order_items oi on oi.id = oie.order_item_id
    where oie.extra_id = 'e1700000-0000-4000-8000-000000000001'
      and oi.order_id <> '04170000-0000-4000-8000-0000000000a1'),
  7.00::numeric,
  'grava o preço do catálogo (7.00), não o do payload (99.99)'
);

select is(
  (select oie.name from public.order_item_extras oie
     join public.order_items oi on oi.id = oie.order_item_id
    where oie.extra_id = 'e1700000-0000-4000-8000-000000000001'
      and oi.order_id <> '04170000-0000-4000-8000-0000000000a1'),
  'Bacon',
  'grava o nome do catálogo'
);

-- ---------------------------------------------------------------
-- 15-17. recusas: sem vínculo / outra loja / indisponível
-- ---------------------------------------------------------------
select is(
  (private.create_order(
     '7a170000-0000-4000-8000-000000000001', 'Cliente', null,
     '[{"product_id":"9a170000-0000-4000-8000-00000000000a","quantity":1,"extras":[{"extra_id":"e1700000-0000-4000-8000-000000000004"}]}]'::jsonb,
     null, false) ->> 'error'),
  'invalid_item',
  'extra da loja sem vínculo ao produto → invalid_item'
);

select is(
  (private.create_order(
     '7a170000-0000-4000-8000-000000000001', 'Cliente', null,
     '[{"product_id":"9a170000-0000-4000-8000-00000000000a","quantity":1,"extras":[{"extra_id":"e1700000-0000-4000-8000-000000000003"}]}]'::jsonb,
     null, false) ->> 'error'),
  'invalid_item',
  'extra de outra loja → invalid_item'
);

select is(
  (private.create_order(
     '7a170000-0000-4000-8000-000000000001', 'Cliente', null,
     '[{"product_id":"9a170000-0000-4000-8000-00000000000a","quantity":1,"extras":[{"extra_id":"e1700000-0000-4000-8000-000000000002"}]}]'::jsonb,
     null, false) ->> 'error'),
  'invalid_item',
  'extra indisponível → invalid_item'
);

-- ---------------------------------------------------------------
-- 18. nenhuma recusas criou pedido (antigo + o do teste 12)
-- 19. avulso da equipe: sem product_id não há vínculo que exigir
-- ---------------------------------------------------------------
select is(
  (select count(*) from public.orders
    where table_id = '7a170000-0000-4000-8000-000000000001'),
  2::bigint,
  'as recusas não criaram pedido algum'
);

select is(
  (private.create_order(
     '7a170000-0000-4000-8000-000000000001', 'Cozinha', null,
     '[{"name":"Pão alho","unit_price":3.5,"quantity":1,"extras":[{"extra_id":"e1700000-0000-4000-8000-000000000001"}]}]'::jsonb,
     null, false) ->> 'ok'),
  'true',
  'avulso da equipe segue aceitando extra da loja (sem product_id)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 20. cliente QR (não-membro) com PIN válido: extra sem extra_id é
--     recusado — só a equipe manda avulso
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.create_order(
     '7a170000-0000-4000-8000-000000000001', 'Cliente QR', null,
     '[{"product_id":"9a170000-0000-4000-8000-00000000000a","quantity":1,"extras":[{"name":"Hack"}]}]'::jsonb,
     '1234', false) ->> 'error'),
  'invalid_item',
  'cliente QR não manda extra sem extra_id'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 21. excluir o adicional: o pedido antigo mantém nome, preço e
--     extra_id vira null (01:132 — pedidos antigos não mudam)
-- ---------------------------------------------------------------
delete from public.product_extras
 where id = 'e1700000-0000-4000-8000-000000000001';

select is(
  (select oie.name || '|' || oie.price::text || '|' || coalesce(oie.extra_id::text, 'null')
     from public.order_item_extras oie
    where oie.order_item_id = '0d170000-0000-4000-8000-000000000001'),
  'Bacon|6.00|null',
  'excluir o adicional mantém o pedido antigo com nome, preço e extra_id nulo'
);

select finish();
rollback;
