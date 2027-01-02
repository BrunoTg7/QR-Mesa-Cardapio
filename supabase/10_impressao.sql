-- ============================================================
-- QR Mesa Cardápio - 10_impressao.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE: S7 - impressão de comanda térmica.
--   1. Coluna `print_settings jsonb` em restaurants
--      (largura do papel 58/80mm + impressão automática)
--
-- Pode rodar mais de uma vez sem erro.
--
-- Sem policy nova: a coluna herda as regras de update de `restaurants`
-- (dono/gerente/super admin). Depende só do 01; rode após a 09.
-- ============================================================

alter table public.restaurants
  add column if not exists print_settings jsonb not null
  default '{"paperWidth": 80, "autoPrint": false}'::jsonb;

-- Fim do 10_impressao.sql.
