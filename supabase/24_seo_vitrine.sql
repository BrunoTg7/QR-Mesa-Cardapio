-- supabase/24_seo_vitrine.sql
-- 1. Add updated_at to restaurants
alter table public.restaurants
  add column if not exists updated_at timestamptz not null default now();

-- 2. Add updated_at to products
alter table public.products
  add column if not exists updated_at timestamptz not null default now();

-- 3. Trigger function (idempotent)
create or replace function private.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- 4. Triggers
drop trigger if exists trigger_restaurants_updated_at on public.restaurants;
create trigger trigger_restaurants_updated_at
  before update on public.restaurants
  for each row execute function private.set_updated_at();

drop trigger if exists trigger_products_updated_at on public.products;
create trigger trigger_products_updated_at
  before update on public.products
  for each row execute function private.set_updated_at();

-- 5. Backfill existing rows
update public.restaurants set updated_at = coalesce(updated_at, created_at, now()) where updated_at is null;
update public.products set updated_at = coalesce(updated_at, created_at, now()) where updated_at is null;

-- 6. Public SEO view for restaurants (published only)
create or replace view public.seo_restaurants with (security_invoker = true) as
select
  id, name, slug, city, logo_url, banner_url, theme_color,
  description, hours, address, phone, updated_at
from public.restaurants
where published = true;

-- 7. Public SEO view for products (available, with restaurant + category join)
create or replace view public.seo_products with (security_invoker = true) as
select
  p.id, p.name, p.description, p.price, p.image,
  coalesce(c.name, '') as category,
  p.stock_qty, p.available, p.schedule, p.updated_at,
  r.slug as restaurant_slug, r.id as restaurant_id
from public.products p
join public.restaurants r on r.id = p.restaurant_id
left join public.categories c on c.id = p.category_id
where p.available = true
  and r.published = true;

-- 8. Grants
grant select on public.seo_restaurants to anon;
grant select on public.seo_products to anon;