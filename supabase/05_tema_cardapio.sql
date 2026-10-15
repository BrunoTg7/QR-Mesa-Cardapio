-- ============================================================
-- QR Mesa Cardápio — 05_tema_cardapio.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE para bancos criados com o 01_schema.sql + 02_identidade_publicacao.sql + 03_perfil_publico.sql
--   1. Coluna theme jsonb no restaurants (font, bg, buttonStyle, buttonText, card, text)
--   2. View pública restaurantes_public passa a expor theme
--   3. Se o 04_trial_assinatura.sql já rodou, a view inclui o predicado trial_ends_at
-- Pode rodar mais de uma vez sem erro.
-- ============================================================

-- ------------------------------------------------------------
-- 1. COLUNA TEMA (jsonb)
--    Guarda as 5 áreas de customização da roadmap S2:
--    font, bg (color + pattern), buttonStyle, buttonText, card, text
--    null = pixel idêntico ao de hoje (D3 do spec S2)
-- ------------------------------------------------------------
alter table public.restaurants add column if not exists theme jsonb;

-- ------------------------------------------------------------
-- 2. VIEW PÚBLICA — recriada de forma condicional
--    Se a coluna trial_ends_at existir (04 já rodou), inclui o predicado de trial.
--    Caso contrário, usa apenas status in ('ativo', 'teste') como no 03.
-- ------------------------------------------------------------
do $$
declare
  has_trial_ends_at boolean;
  view_sql text;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'restaurants'
      and column_name = 'trial_ends_at'
  ) into has_trial_ends_at;

  if has_trial_ends_at then
    view_sql := '
      create or replace view public.restaurants_public as
        select id, name, slug, city, logo_url, banner_url, theme_color, published,
               description, hours, address, phone, theme
        from public.restaurants
        where status = ''ativo''
           or (status = ''teste'' and trial_ends_at > now());
    ';
  else
    view_sql := '
      create or replace view public.restaurants_public as
        select id, name, slug, city, logo_url, banner_url, theme_color, published,
               description, hours, address, phone, theme
        from public.restaurants
        where status in (''ativo'', ''teste'');
    ';
  end if;

  execute view_sql;
end $$;

grant select on public.restaurants_public to anon;
grant select on public.restaurants_public to authenticated;

-- Fim do 05_tema_cardapio.sql.