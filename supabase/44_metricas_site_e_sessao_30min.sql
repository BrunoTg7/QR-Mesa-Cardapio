-- ============================================================
-- QR Mesa Cardápio - 44_metricas_site_e_sessao_30min.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE:
--   1. Deduplicação de visualização de PRATO por 30 minutos:
--      - Mesma pessoa (visitor_id) em menos de 30 min NÃO soma +1 view,
--        mas CONTINUA somando o tempo de tela (total_view_ms) naquela sessão;
--      - Após 30 min, conta nova visualização (+1 views_count).
--   2. Métricas de acesso ao SITE do restaurante:
--      - `restaurant_site_metrics`: views (janela 30 min) e visitantes únicos;
--      - RPC `public.record_site_view(p_restaurant_id, p_visitor_id)`.
--
-- Depende de: 01_schema.sql e 43_cardapio_social_midia_metricas.sql.
-- ============================================================

-- 1. Sessões de visualização de prato (janela de 30 min)
create table if not exists public.product_view_sessions (
  product_id uuid not null references public.products (id) on delete cascade,
  visitor_id text not null check (char_length(visitor_id) between 8 and 100),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  last_counted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (product_id, visitor_id)
);

alter table public.product_view_sessions enable row level security;
-- Sem policy pública: acesso apenas pela RPC security definer.

create or replace function public.record_product_view_session(
  p_product_id uuid,
  p_visitor_id text,
  p_duration_ms integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_visitor text;
  v_ms integer;
  v_last timestamptz;
  v_count_inc integer := 0;
begin
  v_visitor := trim(coalesce(p_visitor_id, ''));
  if char_length(v_visitor) < 8 then
    return jsonb_build_object('ok', false, 'error', 'invalid_visitor');
  end if;

  select restaurant_id into v_restaurant
    from public.products
   where id = p_product_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  v_ms := greatest(500, least(coalesce(p_duration_ms, 0), 600000));

  select last_counted_at into v_last
    from public.product_view_sessions
   where product_id = p_product_id
     and visitor_id = v_visitor;

  if v_last is null or v_last < now() - interval '30 minutes' then
    v_count_inc := 1;
    insert into public.product_view_sessions (product_id, visitor_id, restaurant_id, last_counted_at, updated_at)
    values (p_product_id, v_visitor, v_restaurant, now(), now())
    on conflict (product_id, visitor_id) do update
      set last_counted_at = now(),
          updated_at = now();
  else
    update public.product_view_sessions
       set updated_at = now()
     where product_id = p_product_id
       and visitor_id = v_visitor;
  end if;

  insert into public.product_metrics (product_id, restaurant_id, views_count, total_view_ms, updated_at)
  values (p_product_id, v_restaurant, v_count_inc, v_ms, now())
  on conflict (product_id) do update
    set views_count = public.product_metrics.views_count + v_count_inc,
        total_view_ms = public.product_metrics.total_view_ms + v_ms,
        updated_at = now();

  return jsonb_build_object('ok', true, 'counted', (v_count_inc = 1));
end;
$$;

revoke all on function public.record_product_view_session(uuid, text, integer) from public;
grant execute on function public.record_product_view_session(uuid, text, integer) to anon, authenticated;

-- 2. Métricas de acesso ao SITE do restaurante
create table if not exists public.restaurant_site_metrics (
  restaurant_id uuid primary key references public.restaurants (id) on delete cascade,
  views_count integer not null default 0 check (views_count >= 0),
  unique_visitors integer not null default 0 check (unique_visitors >= 0),
  updated_at timestamptz not null default now()
);

alter table public.restaurant_site_metrics enable row level security;

drop policy if exists restaurant_site_metrics_read on public.restaurant_site_metrics;
create policy restaurant_site_metrics_read on public.restaurant_site_metrics
  for select to authenticated
  using (private.is_member(restaurant_site_metrics.restaurant_id));

grant select on public.restaurant_site_metrics to authenticated;

create table if not exists public.restaurant_site_sessions (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  visitor_id text not null check (char_length(visitor_id) between 8 and 100),
  first_seen_at timestamptz not null default now(),
  last_counted_at timestamptz not null default now(),
  primary key (restaurant_id, visitor_id)
);

alter table public.restaurant_site_sessions enable row level security;
-- Sem policy pública: acesso apenas pela RPC security definer.

create or replace function public.record_site_view(
  p_restaurant_id uuid,
  p_visitor_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_visitor text;
  v_last timestamptz;
  v_views_inc integer := 0;
  v_unique_inc integer := 0;
begin
  v_visitor := trim(coalesce(p_visitor_id, ''));
  if char_length(v_visitor) < 8 then
    return jsonb_build_object('ok', false, 'error', 'invalid_visitor');
  end if;

  if not exists (
    select 1 from public.restaurants where id = p_restaurant_id
  ) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select last_counted_at into v_last
    from public.restaurant_site_sessions
   where restaurant_id = p_restaurant_id
     and visitor_id = v_visitor;

  if v_last is null then
    v_unique_inc := 1;
    v_views_inc := 1;
    insert into public.restaurant_site_sessions (restaurant_id, visitor_id, first_seen_at, last_counted_at)
    values (p_restaurant_id, v_visitor, now(), now());
  elsif v_last < now() - interval '30 minutes' then
    v_views_inc := 1;
    update public.restaurant_site_sessions
       set last_counted_at = now()
     where restaurant_id = p_restaurant_id
       and visitor_id = v_visitor;
  else
    return jsonb_build_object('ok', true, 'counted', false);
  end if;

  insert into public.restaurant_site_metrics (restaurant_id, views_count, unique_visitors, updated_at)
  values (p_restaurant_id, v_views_inc, v_unique_inc, now())
  on conflict (restaurant_id) do update
    set views_count = public.restaurant_site_metrics.views_count + v_views_inc,
        unique_visitors = public.restaurant_site_metrics.unique_visitors + v_unique_inc,
        updated_at = now();

  return jsonb_build_object('ok', true, 'counted', true, 'unique', (v_unique_inc = 1));
end;
$$;

revoke all on function public.record_site_view(uuid, text) from public;
grant execute on function public.record_site_view(uuid, text) to anon, authenticated;

-- Fim do 44_metricas_site_e_sessao_30min.sql.
