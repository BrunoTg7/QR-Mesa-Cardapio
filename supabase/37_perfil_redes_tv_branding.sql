-- ============================================================
-- QR Mesa Cardápio - 37_perfil_redes_tv_branding.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE: perfil público (CEP + redes sociais) e branding da TV.
--
--   1. `restaurants.cep` e `restaurants.social_links` (jsonb)
--   2. View `restaurants_public` passa a expor `cep` e `social_links`
--      (preservando o filtro de status/trial da migração 11)
--   3. RPC `private.tv_orders` devolve `brand` (logo, banner, cor, tema,
--      cidade) para a TV usar a mesma cara da página pública, sem expor
--      nenhum dado sensível de pedido/cliente.
--
-- ORDEM DE PUBLICAÇÃO: o front novo funciona ANTES desta migração - a cadeia
-- de selects cai para o tier sem `cep`/`social_links`, a página pública fica
-- como está e a TV mantém o tema escuro atual. Com a migração aplicada e o
-- front antigo, os campos novos ficam apenas ignorados.
--
-- Reversão (drop na ordem inversa):
--   drop function if exists private.tv_orders(text);  -- e recriar a versão da 28
--   drop view if exists public.restaurants_public;     -- e recriar a versão da 11
--   alter table public.restaurants drop column if exists social_links,
--                                     drop column if exists cep;
--
-- Pode rodar mais de uma vez sem erro. Depende das migrações 01, 02, 03,
-- 04, 05, 11, 28 e 32.
-- ============================================================

-- ------------------------------------------------------------
-- 1. RESTAURANTS - CEP e redes sociais
--    `social_links` guarda URLs já normalizadas pelo front, por rede:
--    {"instagram":"https://...","facebook":"...","tiktok":"...","youtube":"..."}
-- ------------------------------------------------------------
alter table public.restaurants
  add column if not exists cep text not null default '',
  add column if not exists social_links jsonb not null default '{}'::jsonb;

-- ------------------------------------------------------------
-- 2. VIEW PÚBLICA - CEP e redes sociais no fim (create or replace view só
--    permite acrescentar colunas no final). Mantém o filtro de assinatura:
--    ativo sempre; teste só dentro do trial.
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
               description, hours, address, phone, theme, security_settings,
               cep, social_links
        from public.restaurants
        where status = ''ativo''
           or (status = ''teste'' and trial_ends_at > now());
    ';
  else
    view_sql := '
      create or replace view public.restaurants_public as
        select id, name, slug, city, logo_url, banner_url, theme_color, published,
               description, hours, address, phone, theme, security_settings,
               cep, social_links
        from public.restaurants
        where status in (''ativo'', ''teste'');
    ';
  end if;

  execute view_sql;
end $$;

grant select on public.restaurants_public to anon;
grant select on public.restaurants_public to authenticated;

-- ------------------------------------------------------------
-- 3. RPC DA TV - acrescenta `brand` ao retorno da migração 28.
--    Whitelist continua a mesma: número, label, status, status_changed_at.
--    `brand` só tem identidade visual já pública na página do restaurante.
-- ------------------------------------------------------------
create or replace function private.tv_orders(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_name text;
  v_hold int;
  v_logo_url text;
  v_banner_url text;
  v_theme_color text;
  v_theme jsonb;
  v_city text;
begin
  -- `tv_token = p_token` nunca casa com null (revogado) nem com token de
  -- outra loja; unique garante no máximo uma linha.
  select id, name, coalesce(tv_ready_hold_seconds, 60),
         logo_url, banner_url, theme_color, theme, city
    into v_restaurant, v_name, v_hold,
         v_logo_url, v_banner_url, v_theme_color, v_theme, v_city
    from public.restaurants
   where tv_token = p_token;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;

  return jsonb_build_object(
    'ok', true,
    'restaurant', v_name,
    'hold', v_hold,
    'brand', jsonb_build_object(
      'logo_url', coalesce(v_logo_url, ''),
      'banner_url', coalesce(v_banner_url, ''),
      'theme_color', coalesce(nullif(v_theme_color, ''), '#1e4433'),
      'theme', v_theme,
      'city', coalesce(v_city, '')
    ),
    'orders', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'number', o.order_number,
          'label', coalesce(nullif(split_part(o.customer_name, ' ', 1), ''),
                            'Mesa ' || t.number),
          'status', o.status,
          'status_changed_at', o.status_changed_at
        )
        order by o.created_at, o.id)
      from public.orders o
      join public.restaurant_tables t on t.id = o.table_id
      where o.restaurant_id = v_restaurant
        and o.status in ('received', 'preparing', 'ready')
        and coalesce(o.requires_confirmation, false) = false
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function private.tv_orders(text) from public, anon, authenticated;
grant execute on function private.tv_orders(text) to anon, authenticated;

-- Fim do 37_perfil_redes_tv_branding.sql.
