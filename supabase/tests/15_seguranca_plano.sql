-- 15_seguranca_plano.sql - segurança de plano/papel/limite (migração 25).
--
-- O que valida:
--   1. dono edita identidade (nome) normalmente - o trigger não engole
--      update legítimo;
--   2-5. dono NÃO muda status/plan/monthly_price/trial_ends_at da própria
--      loja (42501 - fecha o autosserviço de assinatura, FASE0 §2.2.3);
--   6. super admin (painel /admin) muda status - caminho legítimo;
--   7. sessão sem JWT (migração, pg_cron, RPC definer) muda status -
--      caminho legítimo (webhook é service_role, idem);
--   8-9. cozinha chama cancel_open_bill → 'forbidden' e as contas
--      continuam abertas (§2.2.1);
--   10-11. caixa e dono cancelam (staff = dono/gerente/caixa);
--   12-17. limite de 15 mesas ATIVAS do Básico no servidor: 15 passa,
--      16ª recusada com o MESMO texto do front, editar/desativar acima do
--      limite passa, inativa não conta;
--   18. Profissional não tem limite (mesmo molde do tableLimit do front);
--   19. anon nem tem grant da RPC (42501).
begin;
create extension if not exists pgtap;

select plan(19);

-- ---------------------------------------------------------------
-- Seed (superusuário; trigger handle_new_user cria os profiles)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d1500000-0000-4000-8000-000000000001', 'dono15@teste.local'),
  ('d1500000-0000-4000-8000-000000000002', 'coz15@teste.local'),
  ('d1500000-0000-4000-8000-000000000003', 'caixa15@teste.local'),
  ('d1500000-0000-4000-8000-000000000004', 'fora15@teste.local');

insert into public.restaurants (id, owner_id, name, slug, plan, status, monthly_price, trial_ends_at) values
  ('a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1500000-0000-4000-8000-000000000001',
   'Loja 15 Basico', 'teste-seg-15-a', 'basico', 'teste', 49.90, now() + interval '7 days'),
  ('b1500000-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'd1500000-0000-4000-8000-000000000001',
   'Loja 15 Pro', 'teste-seg-15-b', 'profissional', 'teste', 89.90, now() + interval '7 days');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1500000-0000-4000-8000-000000000001', 'dono'),
  ('a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1500000-0000-4000-8000-000000000002', 'cozinha'),
  ('a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1500000-0000-4000-8000-000000000003', 'caixa'),
  ('b1500000-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'd1500000-0000-4000-8000-000000000001', 'dono');

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7c150015-0000-4000-8000-000000000001',
   'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true),
  ('7c150015-0000-4000-8000-000000000002',
   'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 2, true);

insert into public.bills (id, restaurant_id, table_id, total, status) values
  ('b1500015-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
   'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c150015-0000-4000-8000-000000000001', 40, 'aberta'),
  ('b1500015-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
   'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c150015-0000-4000-8000-000000000001', 25, 'aberta'),
  ('b1500015-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
   'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c150015-0000-4000-8000-000000000002', 60, 'aberta');

-- ---------------------------------------------------------------
-- 1. dono edita identidade normalmente (o trigger deixa)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d1500000-0000-4000-8000-000000000001","role":"authenticated"}';

-- CTE com UPDATE precisa ser o topo do statement (psql/Postgres recusa
-- `select is((with ...))` - "must be at the top level").
with u as (
  update public.restaurants set name = 'Loja 15 Basico Editada'
   where id = 'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
   returning name
)
select is(
  (select name from u),
  'Loja 15 Basico Editada',
  'dono atualiza o nome da própria loja (o trigger não bloqueia identidade)'
);

-- ---------------------------------------------------------------
-- 2-5. dono NÃO mexe em status/plan/mensalidade/trial (42501)
-- ---------------------------------------------------------------
select throws_ok(
  $q$update public.restaurants set status = 'ativo'
       where id = 'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$q$,
  '42501',
  'status, plano, preço e trial são gerenciados pela plataforma',
  'dono não ativa a própria assinatura (25 §1)'
);

select throws_ok(
  $q$update public.restaurants set plan = 'profissional'
       where id = 'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$q$,
  '42501',
  'status, plano, preço e trial são gerenciados pela plataforma',
  'dono não troca de plano sozinho (25 §1)'
);

select throws_ok(
  $q$update public.restaurants set monthly_price = 0
       where id = 'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$q$,
  '42501',
  'status, plano, preço e trial são gerenciados pela plataforma',
  'dono não zera o preço da assinatura (25 §1)'
);

select throws_ok(
  $q$update public.restaurants set trial_ends_at = now() + interval '30 days'
       where id = 'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$q$,
  '42501',
  'status, plano, preço e trial são gerenciados pela plataforma',
  'dono não estende o trial (25 §1)'
);

-- ---------------------------------------------------------------
-- 6. super admin muda status (painel /admin - claim em app_metadata)
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d1500000-0000-4000-8000-000000000004","role":"authenticated",
    "app_metadata":{"role":"super_admin"}}';

with u as (
  update public.restaurants set status = 'ativo'
   where id = 'b1500000-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
   returning status
)
select is(
  (select status from u),
  'ativo',
  'super admin muda status (caminho legítimo do SuperAdmin)'
);

-- ---------------------------------------------------------------
-- 7. sessão sem JWT (migração/pg_cron/RPC definer) muda status
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

select lives_ok(
  $q$update public.restaurants set monthly_price = 89.90
       where id = 'b1500000-bbbb-4bbb-8bbb-bbbbbbbbbbb1'$q$,
  'sessão de plataforma (sem authenticated) atualiza coluna de assinatura'
);

-- ---------------------------------------------------------------
-- 8-9. cozinha NÃO cancela conta aberta e nada muda
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d1500000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (private.cancel_open_bill('7c150015-0000-4000-8000-000000000001') ->> 'error'),
  'forbidden',
  'cozinha não cancela conta aberta (25 §2)'
);

select is(
  (select count(*) from public.bills
    where table_id = '7c150015-0000-4000-8000-000000000001' and status = 'aberta'),
  2::bigint,
  'recusa da cozinha não mexeu nas contas da mesa'
);

-- ---------------------------------------------------------------
-- 10. caixa cancela (staff)
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d1500000-0000-4000-8000-000000000003","role":"authenticated"}';

select is(
  (private.cancel_open_bill('7c150015-0000-4000-8000-000000000001') ->> 'cancelled')::int,
  2,
  'caixa cancela as 2 contas abertas da mesa'
);

-- ---------------------------------------------------------------
-- 11. dono cancela a outra mesa
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d1500000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.cancel_open_bill('7c150015-0000-4000-8000-000000000002') ->> 'cancelled')::int,
  1,
  'dono cancela a conta da mesa 2 (staff)'
);

-- ---------------------------------------------------------------
-- 12-17. limite de 15 mesas ativas do Básico (25 §3)
-- ---------------------------------------------------------------
-- seed já tem 2 ativas (mesas 1 e 2): 13 novas completam as 15 do limite
select lives_ok(
  $q$insert into public.restaurant_tables (restaurant_id, number, active)
       select 'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 100 + g, true
         from generate_series(0, 12) g$q$,
  'dono completa as 15 mesas ativas do limite do Básico'
);

select throws_ok(
  $q$insert into public.restaurant_tables (restaurant_id, number, active)
       values ('a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 115, true)$q$,
  'P0001',
  'Seu plano permite até 15 mesas ativas. Desative uma mesa para ativar outra.',
  '16ª mesa ativa recusada no servidor com o texto do front (25 §3)'
);

select lives_ok(
  $q$update public.restaurant_tables set seats = 6
       where restaurant_id = 'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
         and number = 100$q$,
  'editar mesa acima do limite continua liberado (só barra quem aumenta)'
);

select lives_ok(
  $q$update public.restaurant_tables set active = false
       where restaurant_id = 'a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
         and number = 100$q$,
  'desativar mesa no limite é sempre liberado'
);

select lives_ok(
  $q$insert into public.restaurant_tables (restaurant_id, number, active)
       values ('a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 115, true)$q$,
  'liberou vaga → 16ª mesa entra'
);

select lives_ok(
  $q$insert into public.restaurant_tables (restaurant_id, number, active)
       values ('a1500000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 117, false)$q$,
  'mesa inativa não conta para o limite'
);

-- ---------------------------------------------------------------
-- 18. Profissional não tem limite
-- ---------------------------------------------------------------
select lives_ok(
  $q$insert into public.restaurant_tables (restaurant_id, number, active)
       select 'b1500000-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 200 + g, true
         from generate_series(0, 19) g$q$,
  'Profissional cria 20 mesas ativas sem trava'
);

-- ---------------------------------------------------------------
-- 19. anon não tem grant da RPC (14:999/1007)
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select throws_ok(
  $q$select private.cancel_open_bill('7c150015-0000-4000-8000-000000000001')$q$,
  '42501',
  null,
  'anon sem grant em cancel_open_bill (42501)'
);

reset role;
set local request.jwt.claims to '';

select finish();
rollback;
