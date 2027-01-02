-- ============================================================
-- QR Mesa Cardápio - 46_midia_segura_storage.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE:
--   endurece o bucket público `assets` para receber apenas os formatos
--   canônicos produzidos pelo pipeline de mídia do painel:
--     - imagens: sempre reencodadas no navegador para WebP;
--     - vídeos: MP4 ou WebM (MOV é convertido no navegador).
--   Também trava o caminho do objeto ao padrão seguro
--   `{restaurant_id}/(logo|banner|product|avatar|media)-{uuid}.{ext}`.
--
--   O pipeline em src/lib/media.ts valida assinatura binária, rejeita
--   SVG/HTML/scripts e arquivos disfarçados, e troca o nome original por
--   UUID - esta policy é a segunda camada no Storage.
-- ============================================================

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'assets',
  'assets',
  true,
  26214400, -- 25 MB (vídeos MP4/WebM; imagens já chegam <= 5 MB em WebP)
  array['image/webp', 'video/mp4', 'video/webm']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "assets leitura publica" on storage.objects;
create policy "assets leitura publica" on storage.objects
  for select to public
  using (bucket_id = 'assets');

-- Caminho canônico: 1 pasta = id do restaurante; nome = prefixo-uuid.ext.
-- Imagens: .webp. Vídeos: .mp4/.webm somente com prefixo "media-".
drop policy if exists "assets upload membro" on storage.objects;
create policy "assets upload membro" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'assets'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] in (
      select restaurant_id::text
      from public.restaurant_members
      where user_id = auth.uid()
    )
    and (
      (
        (storage.filename(name)) ~*
          '^(logo|banner|product|avatar|media)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
      )
      or (
        (storage.filename(name)) ~*
          '^media-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$'
      )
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
  )
  with check (
    bucket_id = 'assets'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] in (
      select restaurant_id::text
      from public.restaurant_members
      where user_id = auth.uid()
    )
    and (
      (
        (storage.filename(name)) ~*
          '^(logo|banner|product|avatar|media)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
      )
      or (
        (storage.filename(name)) ~*
          '^media-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$'
      )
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

commit;

-- Fim do 46_midia_segura_storage.sql.
