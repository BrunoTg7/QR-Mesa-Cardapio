-- 18_tv_pedidos.sql - TV de pedidos /tv/:token (Fase 1, item 2;
-- migração 28_tv_pedidos.sql; chaves ampliadas pelas migrações
-- 37_perfil_redes_tv_branding.sql (brand) e 38_tv_orders_nome_mesa.sql
-- (table/name por pedido)).
--
-- O que valida:
--   RPC private.tv_orders (leitura anônima da TV):
--     1. anon executa com token válido;
--     2. nome da loja vem no retorno;
--     3. tempo do "Pronto" vem configurado por loja (45s);
--     4. só os 3 pedidos abertos SEM flag (sinalizado/pago/cancelado fora);
--     5. rótulo = primeiro nome, ou "Mesa N" quando o nome é vazio;
--     6. Preparando inclui received; Pronto é ready;
--     7. token da loja B devolve ok;
--     8. hold é por loja (90s na B);
--     9. loja B enxerga só os próprios pedidos (isolamento);
--    10. chaves por pedido = number/label/name/table/status/
--        status_changed_at (nunca telefone, itens, observações ou valores);
--    11. chaves topo = ok/restaurant/hold/orders/brand;
--    12. status_changed_at presente em todos;
--    13. token errado → invalid_token;
--    14. token vazio → invalid_token;
--    15. token revogado (null) → invalid_token;
--    16. grant de EXECUTE para anon;
--    17. grant de EXECUTE para authenticated;
--    18. token duplicado barrado (unique → 23505);
--    19. hold fora de 10..600 recusado (23514);
--    20. token com menos de 32 caracteres recusado (23514);
--    21. troca de status carimba status_changed_at (gatilho);
--    22. regravar o MESMO status não avança o relógio;
--    23. migração 38: mesa vem separada por pedido;
--    24. migração 38: nome = primeiro nome ('' quando vazio).
begin;
create extension if not exists pgtap;

select plan(24);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d1800000-0000-4000-8000-000000000001', 'donoa18@teste.local'),
  ('d1800000-0000-4000-8000-000000000002', 'donob18@teste.local');

insert into public.restaurants
  (id, owner_id, name, slug, tv_token, tv_ready_hold_seconds) values
  ('a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1800000-0000-4000-8000-000000000001',
   'Loja A 18', 'teste-tv-18',
   'tv18aaaa0000111122223333444455556666777788889999', 45),
  ('a1800000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd1800000-0000-4000-8000-000000000002',
   'Loja B 18', 'teste-tv-b-18',
   'tv18bbbb0000111122223333444455556666777788889999', 90);

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1800000-0000-4000-8000-000000000001', 'dono'),
  ('a1800000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd1800000-0000-4000-8000-000000000002', 'dono');

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7a180000-0000-4000-8000-000000000001', 'a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 4, true),
  ('7a180000-0000-4000-8000-000000000002', 'a1800000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 2, true);

-- Loja A: 3 visíveis (preparing/ready/received) + 1 sinalizado + pago +
-- cancelado (esses três ficam fora da TV).
insert into public.orders (id, restaurant_id, table_id, customer_name, status) values
  ('0d180000-0000-4000-8000-000000000001', 'a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a180000-0000-4000-8000-000000000001', 'Maria Silva', 'preparing'),
  ('0d180000-0000-4000-8000-000000000002', 'a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a180000-0000-4000-8000-000000000001', '', 'ready'),
  ('0d180000-0000-4000-8000-000000000003', 'a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a180000-0000-4000-8000-000000000001', 'João Santos', 'received'),
  ('0d180000-0000-4000-8000-000000000004', 'a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a180000-0000-4000-8000-000000000001', 'Sinalizado', 'preparing'),
  ('0d180000-0000-4000-8000-000000000005', 'a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a180000-0000-4000-8000-000000000001', 'Pago', 'paid'),
  ('0d180000-0000-4000-8000-000000000006', 'a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7a180000-0000-4000-8000-000000000001', 'Cancelado', 'cancelled');

update public.orders
   set requires_confirmation = true, confirmation_reason = 'value'
 where id = '0d180000-0000-4000-8000-000000000004';

-- Loja B: um pedido que a TV da loja A jamais pode ver.
insert into public.orders (id, restaurant_id, table_id, customer_name, status) values
  ('0d180000-0000-4000-8000-000000000007', 'a1800000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   '7a180000-0000-4000-8000-000000000002', 'Carlos', 'preparing');

-- ---------------------------------------------------------------
-- 1-6: leitura anônima com o token da loja A
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.tv_orders('tv18aaaa0000111122223333444455556666777788889999') ->> 'ok')::boolean,
  true,
  '1: anon executa a TV com token válido');

select is(
  private.tv_orders('tv18aaaa0000111122223333444455556666777788889999') ->> 'restaurant',
  'Loja A 18',
  '2: nome da loja vem no retorno');

select is(
  (private.tv_orders('tv18aaaa0000111122223333444455556666777788889999') ->> 'hold')::int,
  45,
  '3: tempo do Pronto vem configurado por loja (45s)');

select is(
  jsonb_array_length(private.tv_orders('tv18aaaa0000111122223333444455556666777788889999') -> 'orders'),
  3,
  '4: só os 3 pedidos abertos sem flag (sinalizado/pago/cancelado fora)');

select is(
  (select array_agg(o ->> 'label' order by (o ->> 'number')::int)
     from jsonb_array_elements(
       private.tv_orders('tv18aaaa0000111122223333444455556666777788889999') -> 'orders') o),
  array['Maria', 'Mesa 4', 'João'],
  '5: rótulo = primeiro nome, ou Mesa N quando o nome é vazio');

select is(
  (select array_agg(o ->> 'status' order by (o ->> 'number')::int)
     from jsonb_array_elements(
       private.tv_orders('tv18aaaa0000111122223333444455556666777788889999') -> 'orders') o),
  array['preparing', 'ready', 'received'],
  '6: Preparando inclui received; Pronto é ready');

-- ---------------------------------------------------------------
-- 23-24: migração 38 - mesa e nome separados no card da TV
-- (rodam aqui, com o token ainda válido e os dados intactos)
-- ---------------------------------------------------------------
select is(
  (select array_agg((o ->> 'table')::int order by (o ->> 'number')::int)
     from jsonb_array_elements(
       private.tv_orders('tv18aaaa0000111122223333444455556666777788889999') -> 'orders') o),
  array[4, 4, 4],
  '23: mesa vem separada por pedido (os 3 são da mesa 4)');

select is(
  (select array_agg(o ->> 'name' order by (o ->> 'number')::int)
     from jsonb_array_elements(
       private.tv_orders('tv18aaaa0000111122223333444455556666777788889999') -> 'orders') o),
  array['Maria', '', 'João'],
  '24: nome = primeiro nome ('' quando o cliente não identificou o pedido)');

-- ---------------------------------------------------------------
-- 7-9: isolamento por loja (token da loja B)
-- ---------------------------------------------------------------
select is(
  (private.tv_orders('tv18bbbb0000111122223333444455556666777788889999') ->> 'ok')::boolean,
  true,
  '7: token da loja B devolve ok');

select is(
  (private.tv_orders('tv18bbbb0000111122223333444455556666777788889999') ->> 'hold')::int,
  90,
  '8: hold é por loja (90s na B)');

select is(
  (select array_agg(o ->> 'label' order by (o ->> 'number')::int)
     from jsonb_array_elements(
       private.tv_orders('tv18bbbb0000111122223333444455556666777788889999') -> 'orders') o),
  array['Carlos'],
  '9: loja B enxerga só os próprios pedidos');

-- ---------------------------------------------------------------
-- 10-12: recorte mínimo dos campos (nunca telefone/itens/valores)
-- ---------------------------------------------------------------
select is(
  (select jsonb_agg(distinct k order by k)
     from jsonb_array_elements(
       private.tv_orders('tv18aaaa0000111122223333444455556666777788889999') -> 'orders') o,
          lateral jsonb_object_keys(o) k),
  '["label","name","number","status","status_changed_at","table"]'::jsonb,
  '10: chaves por pedido = number/label/name/table/status/status_changed_at');

select is(
  (select jsonb_agg(distinct k order by k)
     from jsonb_object_keys(
       private.tv_orders('tv18aaaa0000111122223333444455556666777788889999')) k),
  '["brand","hold","ok","orders","restaurant"]'::jsonb,
  '11: chaves do topo = ok/restaurant/hold/orders/brand (migração 37)');

select is(
  (select count(*)
     from jsonb_array_elements(
       private.tv_orders('tv18aaaa0000111122223333444455556666777788889999') -> 'orders') o
    where o ->> 'status_changed_at' is null),
  0::bigint,
  '12: status_changed_at presente em todos (base do tempo do Pronto)');

-- ---------------------------------------------------------------
-- 13-15: token errado, vazio e revogado não devolvem nada
-- ---------------------------------------------------------------
select is(
  private.tv_orders('token-errado-000000000000000000000000000000000000'),
  '{"ok": false, "error": "invalid_token"}'::jsonb,
  '13: token errado → invalid_token (nenhum dado)');

select is(
  private.tv_orders(''),
  '{"ok": false, "error": "invalid_token"}'::jsonb,
  '14: token vazio → invalid_token');

reset role;
set local request.jwt.claims to '';
update public.restaurants
   set tv_token = null
 where id = 'a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  private.tv_orders('tv18aaaa0000111122223333444455556666777788889999'),
  '{"ok": false, "error": "invalid_token"}'::jsonb,
  '15: token revogado (null) → invalid_token');

-- ---------------------------------------------------------------
-- 16-17: grants da RPC
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

select ok(
  has_function_privilege('anon', 'private.tv_orders(text)', 'EXECUTE'),
  '16: anon pode executar tv_orders');

select ok(
  has_function_privilege('authenticated', 'private.tv_orders(text)', 'EXECUTE'),
  '17: authenticated pode executar (painel)');

-- Restaura o token da loja A (revogado no teste 15) para os testes de
-- constraint abaixo - sem ele, o "duplicado" não teria duplicata.
update public.restaurants
   set tv_token = 'tv18aaaa0000111122223333444455556666777788889999'
 where id = 'a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

-- ---------------------------------------------------------------
-- 18-20: constraints das colunas novas
-- ---------------------------------------------------------------
select throws_ok(
  $q$insert into public.restaurants (id, owner_id, name, slug, tv_token)
       values ('a1800000-cccc-4ccc-8ccc-ccccccccccc3',
               'd1800000-0000-4000-8000-000000000001',
               'Loja C 18', 'teste-tv-c-18',
               'tv18aaaa0000111122223333444455556666777788889999')$q$,
  '23505',
  null,
  '18: token duplicado é barrado (unique)');

select throws_ok(
  $q$update public.restaurants
          set tv_ready_hold_seconds = 5
        where id = 'a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$q$,
  '23514',
  null,
  '19: hold fora de 10..600 é recusado');

select throws_ok(
  $q$update public.restaurants
          set tv_token = 'curto'
        where id = 'a1800000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$q$,
  '23514',
  null,
  '20: token com menos de 32 caracteres é recusado');

-- ---------------------------------------------------------------
-- 21-22: gatilho de status_changed_at
-- ---------------------------------------------------------------
update public.orders
   set status_changed_at = created_at - interval '1 hour'
 where id = '0d180000-0000-4000-8000-000000000001';

update public.orders
   set status = 'ready'
 where id = '0d180000-0000-4000-8000-000000000001';

select is(
  (select status_changed_at from public.orders
    where id = '0d180000-0000-4000-8000-000000000001'),
  now(),
  '21: troca de status carimba status_changed_at = now()');

update public.orders
   set status_changed_at = created_at - interval '1 hour'
 where id = '0d180000-0000-4000-8000-000000000003';

update public.orders
   set status = 'received'
 where id = '0d180000-0000-4000-8000-000000000003';

select is(
  (select status_changed_at from public.orders
    where id = '0d180000-0000-4000-8000-000000000003'),
  (select created_at - interval '1 hour' from public.orders
    where id = '0d180000-0000-4000-8000-000000000003'),
  '22: regravar o mesmo status não avança o relógio');

select * from finish();
rollback;
