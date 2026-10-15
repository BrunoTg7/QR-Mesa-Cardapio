-- ============================================================
-- QR Mesa Cardápio — 03_perfil_publico.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE para bancos criados com o 01/02 antigos:
--   1. Perfil público do restaurante (sobre, horário, endereço, telefone)
--   2. View pública passa a expor esses campos
-- Pode rodar mais de uma vez sem erro.
-- ============================================================

-- ------------------------------------------------------------
-- 1. COLUNAS DE PERFIL PÚBLICO
--    Alimenta a página inicial do restaurante em /cardapio/<slug>.
--    Não são obrigatórias: vazio deixa a seção cair no texto de fallback.
-- ------------------------------------------------------------
alter table public.restaurants add column if not exists description text not null default '';
alter table public.restaurants add column if not exists hours        text not null default '';
alter table public.restaurants add column if not exists address      text not null default '';
alter table public.restaurants add column if not exists phone        text not null default '';

-- ------------------------------------------------------------
-- 2. VIEW PÚBLICA (mesmo conteúdo do 01/02 + as colunas novas)
-- `published` é exposto mas NÃO filtra: cardápio não publicado mostra
-- a tela "em construção" em vez de 404 (QR impresso nunca quebra).
-- A view não é protegida por RLS, então só entra aqui o que a página
-- pública precisa exibir — nada de e-mail, plano, preço ou dono.
-- ------------------------------------------------------------
create or replace view public.restaurants_public as
  select id, name, slug, city, logo_url, banner_url, theme_color, published,
         description, hours, address, phone
  from public.restaurants
  where status in ('ativo', 'teste');

grant select on public.restaurants_public to anon;
grant select on public.restaurants_public to authenticated;

-- Fim do 03_perfil_publico.sql.
