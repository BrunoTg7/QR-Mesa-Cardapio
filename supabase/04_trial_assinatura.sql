-- ============================================================
-- QR Mesa Cardápio — 04_trial_assinatura.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE para bancos criados com o 01/02/03 antigos:
--   1. Coluna trial_ends_at (data real do trial de 7 dias)
--   2. Carência dos restaurantes já existentes em teste
--   3. Gatilho de signup grava trial_ends_at = now() + 7 days
--   4. View pública só expõe quem está ativo ou com trial válido
--   5. Grants da view
-- Pode rodar mais de uma vez sem erro.
--
-- ORDEM: rode este ANTES do 05_tema_cardapio.sql (o 05 depende da coluna).
-- Re-rodar o 04 DEPOIS do 05 também é seguro: a seção 4 preserva a coluna
-- `theme` se ela já existir.
-- ============================================================

-- ------------------------------------------------------------
-- 1. COLUNA DO TRIAL
--    Sem default e sem not null: quem escreve é o trigger (D1 do spec S1),
--    nunca a front-end — mandar data da API seria manipulável.
-- ------------------------------------------------------------
alter table public.restaurants add column if not exists trial_ends_at timestamptz;

-- ------------------------------------------------------------
-- 2. CARÊNCIA DOS EXISTENTES
--    Ninguém é bloqueado de surpresa no próximo login: todo mundo que já
--    está em `teste` ganha 7 dias a partir de agora (D2).
--    Guardado: re-run não estende quem já tem data.
--    Quem já é `ativo` ou `inadimplente` não ganha data — para eles o
--    `status` manda (D3); a data só é lida quando status = 'teste'.
-- ------------------------------------------------------------
update public.restaurants
   set trial_ends_at = now() + interval '7 days'
 where trial_ends_at is null
   and status = 'teste';

-- ------------------------------------------------------------
-- 3. GATILHO DE CADASTRO
--    Corpo integral do 02_identidade_publicacao.sql, acrescido de
--    trial_ends_at no INSERT do restaurante.
-- ------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name        text;
  v_plan        text;
  v_base        text;
  v_slug        text;
  v_try         int := 1;
  v_restaurant  uuid;
  v_rest_name   text;
begin
  v_name := coalesce(
    nullif(new.raw_user_meta_data ->> 'name', ''),
    split_part(coalesce(new.email, ''), '@', 1),
    'Equipe'
  );

  insert into public.profiles (id, email, name)
  values (new.id, new.email, v_name)
  on conflict (id) do nothing;

  v_rest_name := nullif(new.raw_user_meta_data ->> 'restaurant_name', '');
  if v_rest_name is not null then
    v_plan := case
      when new.raw_user_meta_data ->> 'plan' = 'profissional' then 'profissional'
      else 'basico'
    end;

    v_base := trim(both '-' from
      lower(regexp_replace(v_rest_name, '[^a-zA-Z0-9]+', '-', 'g')));
    if v_base = '' then v_base := 'restaurante'; end if;
    v_slug := v_base;

    loop
      begin
        insert into public.restaurants
          (owner_id, name, slug, city, plan, status, monthly_price, trial_ends_at)
        values
          (new.id, v_rest_name, v_slug, null, v_plan, 'teste',
           case when v_plan = 'profissional' then 89.90 else 49.90 end,
           now() + interval '7 days')
        returning id into v_restaurant;
        exit;
      exception when unique_violation then
        v_try := v_try + 1;
        v_slug := v_base || '-' || v_try;
      end;
    end loop;

    insert into public.restaurant_members (restaurant_id, user_id, role)
    values (v_restaurant, new.id, 'dono');
  end if;

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ------------------------------------------------------------
-- 4. VIEW PÚBLICA COM O PREDICADO DE ATIVAÇÃO
--    ativa = status = 'ativo'
--         or (status = 'teste' and trial_ends_at > now())
--
--    Trial vencido (ou nulo, D14) deixa de aparecer no cardápio público e no
--    QR da mesa junto com o painel (D11/D12 do spec S1).
--    Base = colunas do 03_perfil_publico.sql; `description/hours/address/phone`
--    e `theme` entram só se as migrações que os criam já tiverem rodado, para
--    o 04 não regredir nada se for re-executado fora de ordem.
-- ------------------------------------------------------------
do $$
declare
  has_profile boolean;
  has_theme   boolean;
  view_sql    text;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name  = 'restaurants'
      and column_name = 'description'
  ) into has_profile;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name  = 'restaurants'
      and column_name = 'theme'
  ) into has_theme;

  view_sql := '
    create or replace view public.restaurants_public as
      select id, name, slug, city, logo_url, banner_url, theme_color, published'
    || case when has_profile then ',
             description, hours, address, phone' else '' end
    || case when has_theme then ',
             theme' else '' end || '
      from public.restaurants
      where status = ''ativo''
         or (status = ''teste'' and trial_ends_at > now());
  ';

  execute view_sql;
end $$;

-- ------------------------------------------------------------
-- 5. GRANTS
-- ------------------------------------------------------------
grant select on public.restaurants_public to anon;
grant select on public.restaurants_public to authenticated;

-- Fim do 04_trial_assinatura.sql.
