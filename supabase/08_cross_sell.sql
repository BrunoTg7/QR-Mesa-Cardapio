-- ============================================================
-- QR Mesa Cardápio — 08_cross_sell.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE: S5 — venda cruzada (cross-sell) no carrinho.
--   1. Tabela product_suggestions (produto de origem → produtos sugeridos)
--   2. Índice (product_id, position) — o front lê os pares em ordem
--   3. RLS: select público (anon), escrita só membro do restaurante
--
-- Pode rodar mais de uma vez sem erro.
--
-- Sem trigger, sem função, sem RPC — só DDL + policy (D1/D2 do spec S5).
-- As duas FKs são `on delete cascade`: apagou o produto, o par some sozinho.
-- ============================================================

-- ------------------------------------------------------------
-- 1. PARES DE VENDA CRUZADA
--    `position` define a ordem no pop-up (máx. 3 são cortados no front, D9).
--    `unique` impede par duplicado; `check` impede auto-sugestão.
-- ------------------------------------------------------------
create table if not exists public.product_suggestions (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  product_id    uuid not null references public.products (id) on delete cascade,
  suggested_id  uuid not null references public.products (id) on delete cascade,
  position      int  not null default 0,
  created_at    timestamptz not null default now(),
  constraint product_suggestions_unique unique (product_id, suggested_id),
  constraint product_suggestions_no_self check (product_id <> suggested_id)
);

create index if not exists idx_suggestions_product
  on public.product_suggestions (product_id, position);

-- ------------------------------------------------------------
-- 2. ROW LEVEL SECURITY
--    Select livre (D2): os pares derivam de produtos já públicos e só
--    expõem ids — nenhuma informação sensível. Escrita só para membro
--    do restaurante (mesmo `private.is_member` das demais tabelas).
-- ------------------------------------------------------------
alter table public.product_suggestions enable row level security;

drop policy if exists suggestions_select on public.product_suggestions;
create policy suggestions_select on public.product_suggestions
  for select using (true);

drop policy if exists suggestions_write on public.product_suggestions;
create policy suggestions_write on public.product_suggestions
  for all using (private.is_member (restaurant_id))
  with check (private.is_member (restaurant_id));

grant select on public.product_suggestions to anon;
grant select, insert, update, delete on public.product_suggestions to authenticated;

-- Fim do 08_cross_sell.sql.
