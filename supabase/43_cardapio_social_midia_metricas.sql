-- ============================================================
-- QR Mesa Cardápio - 43_cardapio_social_midia_metricas.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE: transforma o cardápio em feed social com
-- galeria (múltiplas fotos e vídeos por prato), tempo de preparo,
-- curtidas e métricas de tempo médio de visualização por prato.
--
-- Storage: o bucket público `assets` já aceita imagens. Para vídeos
-- MP4/WebM/MOV no painel, habilite `video/mp4`, `video/webm` e
-- `video/quicktime` em Storage → Buckets → assets → Allowed MIME types
-- (e limite de arquivo >= 25 MB).
-- ============================================================

-- 1. Tempo estimado de preparo por produto (minutos)
alter table public.products
  add column if not exists prep_time_min smallint
  check (prep_time_min is null or (prep_time_min >= 1 and prep_time_min <= 240));

-- 2. Galeria de mídias por produto (fotos extras e vídeos)
create table if not exists public.product_media (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  kind text not null check (kind in ('image', 'video')),
  url text not null check (char_length(url) between 1 and 2000),
  position smallint not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_product_media_restaurant
  on public.product_media (restaurant_id, product_id, position);

alter table public.product_media enable row level security;

drop policy if exists product_media_public_read on public.product_media;
create policy product_media_public_read on public.product_media
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.restaurants r
      where r.id = product_media.restaurant_id
        and r.published = true
        and r.status in ('ativo', 'teste')
    )
    or private.is_member(product_media.restaurant_id)
  );

drop policy if exists product_media_manage on public.product_media;
create policy product_media_manage on public.product_media
  for all to authenticated
  using (private.is_member(product_media.restaurant_id, array['dono', 'gerente']))
  with check (private.is_member(product_media.restaurant_id, array['dono', 'gerente']));

grant select on public.product_media to anon, authenticated;
grant insert, update, delete on public.product_media to authenticated;

-- 3. Métricas agregadas por produto (leitura pública, escrita só via RPC)
create table if not exists public.product_metrics (
  product_id uuid primary key references public.products (id) on delete cascade,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  likes_count integer not null default 0 check (likes_count >= 0),
  views_count integer not null default 0 check (views_count >= 0),
  total_view_ms bigint not null default 0 check (total_view_ms >= 0),
  updated_at timestamptz not null default now()
);

create index if not exists idx_product_metrics_restaurant
  on public.product_metrics (restaurant_id);

alter table public.product_metrics enable row level security;

drop policy if exists product_metrics_public_read on public.product_metrics;
create policy product_metrics_public_read on public.product_metrics
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.restaurants r
      where r.id = product_metrics.restaurant_id
        and r.published = true
        and r.status in ('ativo', 'teste')
    )
    or private.is_member(product_metrics.restaurant_id)
  );

grant select on public.product_metrics to anon, authenticated;

-- 4. Curtidas deduplicadas por visitante (sem exigir login)
create table if not exists public.product_likes (
  product_id uuid not null references public.products (id) on delete cascade,
  visitor_id text not null check (char_length(visitor_id) between 8 and 100),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (product_id, visitor_id)
);

alter table public.product_likes enable row level security;
-- Sem policy pública de select/insert: escrita e consulta passam só pela RPC.

-- 5. RPC: curtir / descurtir prato atomicamente
create or replace function public.toggle_product_like(
  p_product_id uuid,
  p_visitor_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_liked boolean;
  v_count integer;
begin
  if p_visitor_id is null or char_length(trim(p_visitor_id)) < 8 then
    return jsonb_build_object('ok', false, 'error', 'invalid_visitor');
  end if;

  select restaurant_id into v_restaurant
    from public.products
   where id = p_product_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if exists (
    select 1 from public.product_likes
     where product_id = p_product_id and visitor_id = trim(p_visitor_id)
  ) then
    delete from public.product_likes
     where product_id = p_product_id and visitor_id = trim(p_visitor_id);
    v_liked := false;
  else
    insert into public.product_likes (product_id, visitor_id, restaurant_id)
    values (p_product_id, trim(p_visitor_id), v_restaurant)
    on conflict do nothing;
    v_liked := true;
  end if;

  select count(*)::int into v_count
    from public.product_likes
   where product_id = p_product_id;

  insert into public.product_metrics (product_id, restaurant_id, likes_count, updated_at)
  values (p_product_id, v_restaurant, v_count, now())
  on conflict (product_id) do update
    set likes_count = excluded.likes_count,
        updated_at = now();

  return jsonb_build_object('ok', true, 'liked', v_liked, 'likes_count', v_count);
end;
$$;

revoke all on function public.toggle_product_like(uuid, text) from public;
grant execute on function public.toggle_product_like(uuid, text) to anon, authenticated;

-- 6. RPC: registrar tempo de visualização de um prato (0.5s a 10min)
create or replace function public.record_product_view(
  p_product_id uuid,
  p_duration_ms integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_ms integer;
begin
  select restaurant_id into v_restaurant
    from public.products
   where id = p_product_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  v_ms := greatest(500, least(coalesce(p_duration_ms, 0), 600000));

  insert into public.product_metrics (product_id, restaurant_id, views_count, total_view_ms, updated_at)
  values (p_product_id, v_restaurant, 1, v_ms, now())
  on conflict (product_id) do update
    set views_count = public.product_metrics.views_count + 1,
        total_view_ms = public.product_metrics.total_view_ms + excluded.total_view_ms,
        updated_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.record_product_view(uuid, integer) from public;
grant execute on function public.record_product_view(uuid, integer) to anon, authenticated;

-- Fim do 43_cardapio_social_midia_metricas.sql.
