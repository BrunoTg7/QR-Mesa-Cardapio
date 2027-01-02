-- 11_profiles.sql - diretório de perfis restrito (auditoria 2026-10-29, D-9)
--
-- O que valida:
--   1. autenticado lê o PRÓPRIO perfil e o dos COLEGAS de equipe (mesma loja);
--   2. autenticado NÃO lê perfis de outras lojas nem de quem não divide loja
--      com ele (antes: policy `using (true)` = qualquer logado derrubava a
--      tabela inteira e enumerava todos os e-mails);
--   3. o diretório por e-mail continua existindo, mas só pela RPC
--      private.find_profile_by_email (migração 21): dono/gerente acha
--      qualquer e-mail EXATO (para convidar quem ainda não é colega), sem
--      curinga e sem vazar quem não tem gerência;
--   4. anon nunca toca em profiles (não há grant para o role).
begin;
create extension if not exists pgtap;

select plan(10);

-- ---------------------------------------------------------------
-- Seed (superusuário; o trigger handle_new_user cria os profiles)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('e1100000-0000-4000-8000-000000000001', 'donoa11@teste.local'),
  ('e1100000-0000-4000-8000-000000000002', 'cozinhaa11@teste.local'),
  ('e1100000-0000-4000-8000-000000000003', 'donob11@teste.local'),
  ('e1100000-0000-4000-8000-000000000004', 'semloja11@teste.local');

insert into public.restaurants (id, owner_id, name, slug) values
  ('a1100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'e1100000-0000-4000-8000-000000000001',
   'Loja A 11', 'teste-perfis-11-a'),
  ('b1100000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'e1100000-0000-4000-8000-000000000003',
   'Loja B 11', 'teste-perfis-11-b');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a1100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'e1100000-0000-4000-8000-000000000001', 'dono'),
  ('a1100000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'e1100000-0000-4000-8000-000000000002', 'cozinha'),
  ('b1100000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'e1100000-0000-4000-8000-000000000003', 'dono');

-- ---------------------------------------------------------------
-- 1-2. donoA lê o próprio perfil e o do colega da mesma loja
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"e1100000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select count(*) from public.profiles
    where id = 'e1100000-0000-4000-8000-000000000001'),
  1::bigint,
  'donoA lê o próprio perfil'
);

select is(
  (select count(*) from public.profiles
    where id = 'e1100000-0000-4000-8000-000000000002'),
  1::bigint,
  'donoA lê o perfil do colega da mesma loja (lista de equipe)'
);

-- ---------------------------------------------------------------
-- 3-5. sem loja em comum → 0 linhas (antes era using (true))
-- ---------------------------------------------------------------
select is(
  (select count(*) from public.profiles
    where id = 'e1100000-0000-4000-8000-000000000003'),
  0::bigint,
  'donoA não lê o perfil de donoB (outro tenant)'
);

select is(
  (select count(*) from public.profiles
    where id = 'e1100000-0000-4000-8000-000000000004'),
  0::bigint,
  'donoA não lê o perfil de quem não divide loja'
);

reset role;
set local request.jwt.claims to '';

set local role authenticated;
set local request.jwt.claims to
  '{"sub":"e1100000-0000-4000-8000-000000000004","role":"authenticated"}';

select is(
  (select count(*) from public.profiles
    where id = 'e1100000-0000-4000-8000-000000000001'),
  0::bigint,
  'sem loja não lê o perfil de donoA'
);

-- ---------------------------------------------------------------
-- 6-7. RPC do diretório: dono/gerente acha por e-mail EXATO
--      (serve pra convidar quem ainda não é colega) - inclusive com
--      caixa alta, porque a comparação é case-insensitive.
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

set local role authenticated;
set local request.jwt.claims to
  '{"sub":"e1100000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select id from private.find_profile_by_email('donob11@teste.local')),
  'e1100000-0000-4000-8000-000000000003'::uuid,
  'donoA acha donoB pelo e-mail exato para convidar'
);

select is(
  (select id from private.find_profile_by_email('  DONOB11@TESTE.LOCAL  ')),
  'e1100000-0000-4000-8000-000000000003'::uuid,
  'RPC ignora caixa e espaços (match exato normalizado)'
);

-- ---------------------------------------------------------------
-- 8-9. sem gerência ou e-mail inexistente → 0 linhas (sem vazar se a
--      conta existe)
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

set local role authenticated;
set local request.jwt.claims to
  '{"sub":"e1100000-0000-4000-8000-000000000004","role":"authenticated"}';

select is(
  (select count(*) from private.find_profile_by_email('donoa11@teste.local')),
  0::bigint,
  'quem não é dono/gerente não consulta o diretório'
);

reset role;
set local request.jwt.claims to '';

set local role authenticated;
set local request.jwt.claims to
  '{"sub":"e1100000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select count(*) from private.find_profile_by_email('ninguem11@teste.local')),
  0::bigint,
  'e-mail inexistente devolve 0 linhas'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 10. anon: sem grant em profiles → permission denied (42501)
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select throws_ok(
  $$select email from public.profiles$$,
  '42501',
  null,
  'anon não tem grant em profiles'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
