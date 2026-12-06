-- supabase/tests/14_seo.sql
begin;

select plan(6);

-- updated_at exists and trigger works
select has_column('public.restaurants', 'updated_at', 'restaurants has updated_at');
select has_column('public.products', 'updated_at', 'products has updated_at');

-- Trigger updates updated_at on restaurant update
do $$
declare
  v_id uuid;
  v_before timestamptz;
  v_after timestamptz;
begin
  insert into public.restaurants (owner_id, name, slug, city, plan, status, monthly_price)
  values (gen_random_uuid(), 'Test Rest', 'test-rest', 'City', 'basico', 'ativo', 49.90)
  returning id, updated_at into v_id, v_before;
  perform pg_sleep(0.01);
  update public.restaurants set name = 'Test Rest 2' where id = v_id;
  select updated_at into v_after from public.restaurants where id = v_id;
  select isnt(v_before, v_after, 'restaurant updated_at changes on update');
end $$;

-- Trigger updates updated_at on product update
do $$
declare
  v_rest_id uuid;
  v_cat_id uuid;
  v_prod_id uuid;
  v_before timestamptz;
  v_after timestamptz;
begin
  insert into public.restaurants (owner_id, name, slug, city, plan, status, monthly_price)
  values (gen_random_uuid(), 'Test Rest 2', 'test-rest-2', 'City', 'basico', 'ativo', 49.90)
  returning id into v_rest_id;
  insert into public.categories (restaurant_id, name)
  values (v_rest_id, 'Cat')
  returning id into v_cat_id;
  insert into public.products (restaurant_id, category_id, name, description, price, image, available, stock_qty, schedule)
  values (v_rest_id, v_cat_id, 'Test Prod', 'Desc', 10.00, '/img.jpg', true, 5, '[]'::jsonb)
  returning id, updated_at into v_prod_id, v_before;
  perform pg_sleep(0.01);
  update public.products set price = 12.00 where id = v_prod_id;
  select updated_at into v_after from public.products where id = v_prod_id;
  select isnt(v_before, v_after, 'product updated_at changes on update');
end $$;

-- Views expose only published/available
select results_eq(
  $$ select count(*) from public.seo_restaurants $$,
  $$ select count(*) from public.restaurants where published = true $$,
  'seo_restaurants matches published restaurants'
);

select results_eq(
  $$ select count(*) from public.seo_products $$,
  $$ select count(*) from public.products p join public.restaurants r on r.id = p.restaurant_id
       where p.available = true and r.published = true $$,
  'seo_products matches available products of published restaurants'
);

-- anon can select
select has_any_column_privilege('anon', 'public.seo_restaurants', 'select', 'anon can select seo_restaurants');
select has_any_column_privilege('anon', 'public.seo_products', 'select', 'anon can select seo_products');

select * from finish();
rollback;