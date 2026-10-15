-- ============================================================
-- QR Mesa Cardápio — 02_identidade_publicacao.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE para bancos criados com o 01_schema.sql antigo:
--   1. Identidade do restaurante (logo, banner, cor, QR, publicação)
--   2. Publicação do cardápio (rascunho → publicado)
--   3. Gatilho de signup sem categorias/mesas pré-criadas
--   4. Storage (bucket público "assets" para logo/banner/fotos)
--   5. Update liberado para dono E gerente
-- Pode rodar mais de uma vez sem erro.
-- ============================================================

-- ------------------------------------------------------------
-- 1. COLUNAS DE IDENTIDADE + PUBLICAÇÃO
-- ------------------------------------------------------------
alter table public.restaurants add column if not exists logo_url    text not null default '';
alter table public.restaurants add column if not exists banner_url  text not null default '';
alter table public.restaurants add column if not exists theme_color text not null default '#1e4433';
alter table public.restaurants add column if not exists qr_style    jsonb;

-- Backfill SOMENTE na primeira execução: se `published` acabou de nascer, todos
-- os restaurantes já estavam no ar antes desta feature. Re-executar a migração
-- depois não pode republicar um cardápio que o dono deixou em rascunho.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name  = 'restaurants'
      and column_name = 'published'
  ) then
    alter table public.restaurants add column published boolean not null default false;
    update public.restaurants set published = true;
  end if;
end $$;

-- ------------------------------------------------------------
-- 2. VIEW PÚBLICA (mesmo conteúdo do 01_schema.sql)
-- `published` é exposto mas NÃO filtra: cardápio não publicado mostra
-- a tela "em construção" em vez de 404 (QR impresso nunca quebra).
-- ------------------------------------------------------------
create or replace view public.restaurants_public as
  select id, name, slug, city, logo_url, banner_url, theme_color, published
  from public.restaurants
  where status in ('ativo', 'teste');

grant select on public.restaurants_public to anon;
grant select on public.restaurants_public to authenticated;

-- ------------------------------------------------------------
-- 3. POLICY DE UPDATE: dono E gerente (tema, identidade, publicar)
-- ------------------------------------------------------------
drop policy if exists restaurants_update on public.restaurants;
create policy restaurants_update on public.restaurants
  for update to authenticated
  using (
    owner_id = auth.uid()
    or private.is_member(id, array['dono', 'gerente'])
    or private.is_super_admin()
  )
  with check (
    owner_id = auth.uid()
    or private.is_member(id, array['dono', 'gerente'])
    or private.is_super_admin()
  );

-- ------------------------------------------------------------
-- 4. GATILHO DE CADASTRO SEM CATEGORIAS/MESAS PRÉ-CRIADAS
--    (substitui a versão antiga que injetava 4 categorias e 15 mesas)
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
          (owner_id, name, slug, city, plan, status, monthly_price)
        values
          (new.id, v_rest_name, v_slug, null, v_plan, 'teste',
           case when v_plan = 'profissional' then 89.90 else 49.90 end)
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
-- 5. STORAGE — bucket público "assets"
--    Caminho: {restaurant_id}/{arquivo} — o prefixo é a "pasta" que a
--    policy confere, então um membro só grava na pasta do próprio
--    restaurante. Leitura é pública (URLs entram em <img> do cardápio).
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'assets', 'assets', true, 5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'image/gif']
)
on conflict (id) do update set public = true;

drop policy if exists "assets leitura publica" on storage.objects;
create policy "assets leitura publica" on storage.objects
  for select to public
  using (bucket_id = 'assets');

drop policy if exists "assets upload membro" on storage.objects;
create policy "assets upload membro" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'assets'
    and (storage.foldername(name))[1] in (
      select restaurant_id::text
      from public.restaurant_members
      where user_id = auth.uid()
    )
  );

drop policy if exists "assets update membro" on storage.objects;
create policy "assets update membro" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'assets'
    and (storage.foldername(name))[1] in (
      select restaurant_id::text
      from public.restaurant_members
      where user_id = auth.uid()
    )
  );

drop policy if exists "assets delete membro" on storage.objects;
create policy "assets delete membro" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'assets'
    and (storage.foldername(name))[1] in (
      select restaurant_id::text
      from public.restaurant_members
      where user_id = auth.uid()
    )
  );

-- Fim do 02_identidade_publicacao.sql.
