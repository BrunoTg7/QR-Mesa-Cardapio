-- ============================================================
-- QR Mesa Cardápio - 09_nps.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE: S6 - pós-pedido: obrigado + NPS no fecho da comanda.
--   1. Tabela nps_ratings (nota 1-5 + comentário opcional por mesa)
--   2. Índice (restaurant_id, created_at desc) - leitura pronta pro painel
--   3. RLS: insert anon/authenticated (mesa ativa do restaurante),
--      select só membro (D13)
--
-- Pode rodar mais de uma vez sem erro.
--
-- Sem trigger, sem função, sem RPC - só DDL + policy. Depende só de tabelas
-- do 01 (restaurants, restaurant_tables); rode após as migrações 04→08.
-- ============================================================

-- ------------------------------------------------------------
-- 1. AVALIAÇÕES NPS
--    `score` 1-5 (Péssimo…Excelente). `comment` e `guest_name` vazios por
--    padrão: a avaliação pode ser só a nota.
-- ------------------------------------------------------------
create table if not exists public.nps_ratings (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  table_id      uuid not null references public.restaurant_tables (id) on delete cascade,
  score         smallint not null check (score between 1 and 5),
  comment       text not null default '',
  guest_name    text not null default '',
  created_at    timestamptz not null default now()
);

create index if not exists idx_nps_restaurant_created
  on public.nps_ratings (restaurant_id, created_at desc);

-- ------------------------------------------------------------
-- 2. ROW LEVEL SECURITY
--    Insert aberto pro cliente final (anon) no mesmo padrão do
--    `orders_insert`: só grava se a mesa pertencer ao restaurante da linha e
--    estiver ativa. Select é de membro - leitura já sai protegida pro painel.
-- ------------------------------------------------------------
alter table public.nps_ratings enable row level security;

drop policy if exists nps_insert on public.nps_ratings;
create policy nps_insert on public.nps_ratings
  for insert to anon, authenticated
  with check (exists (
    select 1 from public.restaurant_tables t
    where t.id = nps_ratings.table_id
      and t.restaurant_id = nps_ratings.restaurant_id
      and t.active = true
  ));

drop policy if exists nps_select on public.nps_ratings;
create policy nps_select on public.nps_ratings
  for select using (private.is_member (restaurant_id));

grant insert on public.nps_ratings to anon;
grant select, insert on public.nps_ratings to authenticated;

-- Fim do 09_nps.sql.
