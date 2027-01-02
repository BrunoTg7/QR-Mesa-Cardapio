-- 19_waiter_calls.sql - chamar garçom e pedir a conta (Fase 1, item 3)
--
-- Cobre a migração 29:
--    1. criação anônima com segredo do QR + PIN da sessão (ok + already);
--    2. chaves do recorte "call" = id/type/status/created_at;
--    3. toque repetido idempotente (already=true, não duplica);
--    4. tipo fora de waiter/bill → invalid_type;
--    5. segredo errado → invalid_qr_key;
--    6. PIN errado → pin_invalid;
--    7. mesa sem sessão → no_session;
--    8. mesa inativa → table_inactive;
--    9. pedir a conta convive com a chamada de garçom aberta;
--   10. duas linhas no total (os recusos não criaram nada);
--   11. membro lê as chamadas da própria mesa (RLS select);
--   12. membro atende a chamada (update simples);
--   13. gatilho preenche attended_at;
--   14. attended_by = auth.uid(), não o payload;
--   15. membro não insere direto (42501) - só a RPC cria;
--   16. membro de outra loja não vê nada;
--   17. membro de outra loja não atende chamada alheia (0 linhas);
--   18. anon sem select direto (grant revogado);
--   19. anon não insere direto;
--   20. rechamar antes de 60s → cooldown;
--   21. cooldown devolve retry_after (1..60);
--   22. a mesa lê o status com o segredo do QR;
--   23. devolve waiter atendida + bill aberta (2 linhas);
--   24. waiter aparece como atendida (janela de 30 min);
--   25. bill segue aberta;
--   26. leitura com segredo errado → invalid_qr_key;
--   27. isolamento - mesa da loja B não enxerga chamadas de A;
--   28. membro lê sem segredo (is_member pula a chave);
--   29. após o cooldown (backdate) a chamada reabre;
--   30. três linhas no total;
--   31. índice único parcial barra a segunda chamada aberta (23505);
--   32. check do tipo barra valor fora de waiter/bill (23514);
--   33. regravar attended não é barrado (mesmo status);
--   34. gatilho só dispara em open→attended (não re-carimba);
--   35-38. grants de EXECUTE das duas RPCs (anon e authenticated);
--   39-42. grants da tabela (anon sem select, membro com select/update,
--          membro sem insert).
begin;
create extension if not exists pgtap;

select plan(42);

-- ---------------------------------------------------------------
-- Seed (superusuário, fora dos blocos de impersonação)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d1900000-0000-4000-8000-000000000001', 'donoa19@teste.local'),
  ('d1900000-0000-4000-8000-000000000002', 'donob19@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1900000-0000-4000-8000-000000000001',
   'Loja A 19', 'teste-waiter-19'),
  ('a1900000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd1900000-0000-4000-8000-000000000002',
   'Loja B 19', 'teste-waiter-b-19');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1900000-0000-4000-8000-000000000001', 'dono'),
  ('a1900000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd1900000-0000-4000-8000-000000000002', 'dono');

-- Mesa ativa da A (sessão aberta), mesa ativa da B (SEM sessão) e mesa
-- inativa da A para os recusos.
insert into public.restaurant_tables (id, restaurant_id, number, active, qr_secret) values
  ('7a190000-0000-4000-8000-000000000001', 'a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   4, true, 'a1a1a1a1-1900-4000-8000-000000000001'),
  ('7a190000-0000-4000-8000-000000000002', 'a1900000-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   2, true, 'b1b1b1b1-1900-4000-8000-000000000002'),
  ('7a190000-0000-4000-8000-000000000003', 'a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   9, false, 'c1c1c1c1-1900-4000-8000-000000000003');

insert into public.table_pins (table_id, pin_code) values
  ('7a190000-0000-4000-8000-000000000001', '1234');

-- ---------------------------------------------------------------
-- Bloco 1 - anon cria pelo cardápio (segredo do QR + PIN)
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  private.waiter_call_create('7a190000-0000-4000-8000-000000000001',
                             'a1a1a1a1-1900-4000-8000-000000000001',
                             'waiter', '1234') - 'call',
  '{"ok": true, "already": false}'::jsonb,
  '1: anon cria a chamada com segredo do QR + PIN da sessão');

select is(
  (select jsonb_agg(k order by k) from jsonb_object_keys(
     private.waiter_call_create('7a190000-0000-4000-8000-000000000001',
                                'a1a1a1a1-1900-4000-8000-000000000001',
                                'waiter', '1234') -> 'call') k),
  '["created_at","id","status","type"]'::jsonb,
  '2: recorte do call = id/type/status/created_at (nada mais vaza)');

select is(
  private.waiter_call_create('7a190000-0000-4000-8000-000000000001',
                             'a1a1a1a1-1900-4000-8000-000000000001',
                             'waiter', '1234') - 'call',
  '{"ok": true, "already": true}'::jsonb,
  '3: toque repetido devolve a chamada já aberta (idempotente)');

select is(
  private.waiter_call_create('7a190000-0000-4000-8000-000000000001',
                             'a1a1a1a1-1900-4000-8000-000000000001',
                             'water', '1234'),
  '{"ok": false, "error": "invalid_type"}'::jsonb,
  '4: tipo fora de waiter/bill → invalid_type');

select is(
  private.waiter_call_create('7a190000-0000-4000-8000-000000000001',
                             'f1f1f1f1-1900-4000-8000-000000000009',
                             'waiter', '1234'),
  '{"ok": false, "error": "invalid_qr_key"}'::jsonb,
  '5: segredo errado → invalid_qr_key');

select is(
  private.waiter_call_create('7a190000-0000-4000-8000-000000000001',
                             'a1a1a1a1-1900-4000-8000-000000000001',
                             'waiter', '9999'),
  '{"ok": false, "error": "pin_invalid"}'::jsonb,
  '6: PIN errado → pin_invalid');

select is(
  private.waiter_call_create('7a190000-0000-4000-8000-000000000002',
                             'b1b1b1b1-1900-4000-8000-000000000002',
                             'waiter', '1234'),
  '{"ok": false, "error": "no_session"}'::jsonb,
  '7: mesa sem sessão (sem linha em table_pins) → no_session');

select is(
  private.waiter_call_create('7a190000-0000-4000-8000-000000000003',
                             'c1c1c1c1-1900-4000-8000-000000000003',
                             'waiter', '1234'),
  '{"ok": false, "error": "table_inactive"}'::jsonb,
  '8: mesa inativa → table_inactive');

select is(
  private.waiter_call_create('7a190000-0000-4000-8000-000000000001',
                             'a1a1a1a1-1900-4000-8000-000000000001',
                             'bill', '1234') - 'call',
  '{"ok": true, "already": false}'::jsonb,
  '9: pedir a conta convive com a chamada de garçom aberta');

-- ---------------------------------------------------------------
-- Superusuário confere o resultado dos recusos
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

select is(
  (select count(*) from public.waiter_calls), 2::bigint,
  '10: duas linhas (waiter + bill) - os recusos não criaram nada');

-- ---------------------------------------------------------------
-- Bloco 2 - membro da loja A lê e atende
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"d1900000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select count(*) from public.waiter_calls), 2::bigint,
  '11: membro da loja lê as chamadas da própria mesa');

with u as (
  update public.waiter_calls set status = 'attended'
   where table_id = '7a190000-0000-4000-8000-000000000001'
     and type = 'waiter' and status = 'open'
  returning 1
)
select is((select count(*) from u), 1::bigint,
  '12: membro atende a chamada aberta');

select ok(
  (select attended_at is not null
     from public.waiter_calls
    where table_id = '7a190000-0000-4000-8000-000000000001' and type = 'waiter'),
  '13: gatilho preenche attended_at');

select is(
  (select attended_by from public.waiter_calls
    where table_id = '7a190000-0000-4000-8000-000000000001' and type = 'waiter'),
  'd1900000-0000-4000-8000-000000000001'::uuid,
  '14: attended_by = quem atendeu (auth.uid), não o payload');

select throws_ok(
  $q$insert into public.waiter_calls (restaurant_id, table_id, type)
    values ('a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            '7a190000-0000-4000-8000-000000000001', 'waiter')$q$,
  '42501', null,
  '15: membro não insere direto - só a RPC cria');

-- ---------------------------------------------------------------
-- Bloco 3 - membro da loja B não enxerga nada de A
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';
set local role authenticated;
set local request.jwt.claims to '{"sub":"d1900000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select count(*) from public.waiter_calls), 0::bigint,
  '16: membro de outra loja não vê nenhuma chamada');

with u as (
  update public.waiter_calls set status = 'attended'
   where table_id = '7a190000-0000-4000-8000-000000000001'
  returning 1
)
select is((select count(*) from u), 0::bigint,
  '17: membro de outra loja não atende chamada alheia');

-- ---------------------------------------------------------------
-- Bloco 4 - anon: acesso direto negado, cooldown e leitura da mesa
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select throws_ok('select id from public.waiter_calls', '42501', null,
  '18: anon sem select direto na tabela (grant revogado)');

select throws_ok(
  $q$insert into public.waiter_calls (restaurant_id, table_id, type)
    values ('a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            '7a190000-0000-4000-8000-000000000001', 'waiter')$q$,
  '42501', null,
  '19: anon não insere direto');

select is(
  private.waiter_call_create('7a190000-0000-4000-8000-000000000001',
                             'a1a1a1a1-1900-4000-8000-000000000001',
                             'waiter', '1234') ->> 'error',
  'cooldown',
  '20: rechamar antes de 60s → cooldown');

select ok(
  ((private.waiter_call_create('7a190000-0000-4000-8000-000000000001',
                               'a1a1a1a1-1900-4000-8000-000000000001',
                               'waiter', '1234') ->> 'retry_after')::int
   between 1 and 60),
  '21: cooldown devolve retry_after');

select is(
  (private.table_waiter_calls('7a190000-0000-4000-8000-000000000001',
                              'a1a1a1a1-1900-4000-8000-000000000001') ->> 'ok'),
  'true',
  '22: a mesa lê o status com o segredo do QR');

select is(
  jsonb_array_length(private.table_waiter_calls(
    '7a190000-0000-4000-8000-000000000001',
    'a1a1a1a1-1900-4000-8000-000000000001') -> 'calls'),
  2,
  '23: devolve waiter atendida + bill aberta (2 linhas)');

select is(
  (select c->>'status' from jsonb_array_elements(private.table_waiter_calls(
     '7a190000-0000-4000-8000-000000000001',
     'a1a1a1a1-1900-4000-8000-000000000001') -> 'calls') c
    where c->>'type' = 'waiter'),
  'attended',
  '24: waiter aparece como atendida (janela de 30 min)');

select is(
  (select c->>'status' from jsonb_array_elements(private.table_waiter_calls(
     '7a190000-0000-4000-8000-000000000001',
     'a1a1a1a1-1900-4000-8000-000000000001') -> 'calls') c
    where c->>'type' = 'bill'),
  'open',
  '25: bill segue aberta');

select is(
  (private.table_waiter_calls('7a190000-0000-4000-8000-000000000001',
                              'f1f1f1f1-1900-4000-8000-000000000009') ->> 'error'),
  'invalid_qr_key',
  '26: leitura com segredo errado → invalid_qr_key');

select is(
  private.table_waiter_calls('7a190000-0000-4000-8000-000000000002',
                             'b1b1b1b1-1900-4000-8000-000000000002'),
  '{"ok": true, "calls": []}'::jsonb,
  '27: isolamento - a mesa da loja B não enxerga chamadas de A');

-- ---------------------------------------------------------------
-- Bloco 5 - membro lê sem segredo (preview do painel)
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';
set local role authenticated;
set local request.jwt.claims to '{"sub":"d1900000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.table_waiter_calls('7a190000-0000-4000-8000-000000000001',
                              null) ->> 'ok'),
  'true',
  '28: membro lê sem segredo (is_member pula a chave)');

-- ---------------------------------------------------------------
-- Superusuário envelhece a chamada para liberar o cooldown
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

update public.waiter_calls
   set created_at = created_at - interval '2 minutes'
 where table_id = '7a190000-0000-4000-8000-000000000001'
   and type = 'waiter';

set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  private.waiter_call_create('7a190000-0000-4000-8000-000000000001',
                             'a1a1a1a1-1900-4000-8000-000000000001',
                             'waiter', '1234') - 'call',
  '{"ok": true, "already": false}'::jsonb,
  '29: depois do cooldown a chamada reabre');

-- ---------------------------------------------------------------
-- Superusuário: contagem final, constraints e "não re-carimba"
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

select is(
  (select count(*) from public.waiter_calls), 3::bigint,
  '30: três linhas no total (waiter atendida, bill, waiter reaberta)');

select throws_ok(
  $q$insert into public.waiter_calls (restaurant_id, table_id, type)
    values ('a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            '7a190000-0000-4000-8000-000000000001', 'waiter')$q$,
  '23505', null,
  '31: índice único parcial barra a segunda chamada aberta do mesmo tipo');

select throws_ok(
  $q$insert into public.waiter_calls (restaurant_id, table_id, type)
    values ('a1900000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            '7a190000-0000-4000-8000-000000000001', 'water')$q$,
  '23514', null,
  '32: check do tipo barra valor fora de waiter/bill');

-- Atendimento antigo marcado à mão: se o gatilho re-carimbasse ao
-- regravar o mesmo status, este valor seria perdido.
update public.waiter_calls
   set attended_at = '2026-01-01T00:00:00+00'
 where table_id = '7a190000-0000-4000-8000-000000000001'
   and type = 'waiter' and status = 'attended';

set local role authenticated;
set local request.jwt.claims to '{"sub":"d1900000-0000-4000-8000-000000000001","role":"authenticated"}';

with u as (
  update public.waiter_calls set status = 'attended'
   where table_id = '7a190000-0000-4000-8000-000000000001'
     and type = 'waiter' and status = 'attended'
  returning 1
)
select is((select count(*) from u), 1::bigint,
  '33: regravar attended não é barrado (mesmo status)');

select is(
  (select attended_at from public.waiter_calls
    where table_id = '7a190000-0000-4000-8000-000000000001'
      and type = 'waiter' and status = 'attended'),
  '2026-01-01T00:00:00+00'::timestamptz,
  '34: gatilho só dispara em open→attended (não re-carimba)');

-- ---------------------------------------------------------------
-- Grants - a régua por tabela da casa (migrações 11/14/15/23)
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

select ok(
  has_function_privilege('anon',
    'private.waiter_call_create(uuid, uuid, text, text)', 'EXECUTE'),
  '35: anon executa a criação (botão do cardápio)');

select ok(
  has_function_privilege('authenticated',
    'private.waiter_call_create(uuid, uuid, text, text)', 'EXECUTE'),
  '36: equipe logada executa a criação (preview do painel)');

select ok(
  has_function_privilege('anon',
    'private.table_waiter_calls(uuid, uuid)', 'EXECUTE'),
  '37: anon executa a leitura da mesa');

select ok(
  has_function_privilege('authenticated',
    'private.table_waiter_calls(uuid, uuid)', 'EXECUTE'),
  '38: equipe logada executa a leitura da mesa');

select ok(
  not has_table_privilege('anon', 'public.waiter_calls', 'SELECT'),
  '39: anon sem select direto (grant revogado)');

select ok(
  has_table_privilege('authenticated', 'public.waiter_calls', 'SELECT'),
  '40: membro com select (banner do painel)');

select ok(
  has_table_privilege('authenticated', 'public.waiter_calls', 'UPDATE'),
  '41: membro com update (marcar atendido)');

select ok(
  not has_table_privilege('authenticated', 'public.waiter_calls', 'INSERT'),
  '42: membro sem insert - criação só pela RPC');

select * from finish();
rollback;
