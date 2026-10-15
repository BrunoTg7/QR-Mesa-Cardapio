-- =============================================================
-- QR Mesa Cardapio - fix_storage_assets.sql
-- Execute no Supabase Dashboard > SQL Editor > New query > Run
-- Migracao AVULSA (fora da numeracao 01..15): storage do bucket "assets".
--
-- Por que este arquivo existe:
--   Em 2026-10-07 a leitura da API confirmou que o bucket NAO existe no banco
--   de producao (GET /storage/v1/bucket/assets -> 404 NoSuchBucket;
--   GET /storage/v1/bucket -> []), ou seja o upload de logo/banner/foto de
--   produto do painel (src/ImageField.tsx -> uploadRestaurantAsset) esta
--   quebrado. O bloco de storage do 01_schema.sql:632-684 nunca chegou a rodar.
--
-- POR QUE NAO RODAR O 01 INTEIRO DE NOVO:
--   O 01 recria private.handle_new_user() na versao BASE. As migracoes 02 e 04
--   recriam essa mesma funcao com mais campos (identidade/slug no 02,
--   trial_ends_at no 04). Re-rodar o 01 inteiro REVOGA essas melhorias no
--   gatilho de signup - por isso este fix contem SOMENTE o bloco de storage.
--
-- Pode rodar mais de uma vez sem erro (on conflict + drop policy if exists).
-- =============================================================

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

-- Fim do fix_storage_assets.sql.
