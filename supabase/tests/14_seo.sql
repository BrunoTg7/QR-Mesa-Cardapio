-- supabase/tests/14_seo.sql
-- Cobertura da migração 24_seo_vitrine.sql (colunas/trigger de updated_at,
-- views de feed e grants do anon).
--
-- Correções da Fase 0 (falha pré-existente no main):
--   * owner com UUID aleatório violava a FK restaurants.owner_id → auth.users
--     e derrubava a transação inteira → agora é um auth.users de seed;
--   * `isnt(before, after)` não podia passar: o trigger (24:14) grava now(),
--     FIXO na transação → o update força um valor antigo e o teste prova que
--     o trigger sobrescreveu;
--   * asserções dentro de `DO` não emitem linha TAP (resultado descartado) e
--     o plan(6) não batia com as 8 asserções → setup em DO, asserts no topo.
begin;

select plan(8);

-- updated_at exists and trigger works
-- (nome SEM schema: esta versão do pgTAP não casa "public.restaurants"
-- em has_column - só o relname)
select has_column('restaurants', 'updated_at', 'restaurants has updated_at');
select has_column('products', 'updated_at', 'products has updated_at');

-- owner real: restaurants.owner_id tem FK para auth.users (01_schema:27)
insert into auth.users (id, email) values
  ('e1400000-0000-4000-8000-000000000014', 'dono14@teste.local');

create temp table _seo_probe (
  kind     text primary key,
  before_at timestamptz not null,
  after_at  timestamptz not null
);

-- loja: dispara o trigger e captura before/after
do $$
declare
  v_id uuid;
  v_before timestamptz;
  v_after timestamptz;
begin
  insert into public.restaurants (owner_id, name, slug, city, plan, status, monthly_price)
  values ('e1400000-0000-4000-8000-000000000014', 'Test Rest', 'test-rest', 'City', 'basico', 'ativo', 49.90)
  returning id, updated_at into v_id, v_before;
  update public.restaurants
     set name = 'Test Rest 2', updated_at = '2000-01-01T00:00:00Z'
   where id = v_id;
  select updated_at into v_after from public.restaurants where id = v_id;
  insert into _seo_probe values ('restaurant', v_before, v_after);
end $$;

-- produto: mesmo molde
do $$
declare
  v_rest_id uuid;
  v_cat_id uuid;
  v_prod_id uuid;
  v_before timestamptz;
  v_after timestamptz;
begin
  insert into public.restaurants (owner_id, name, slug, city, plan, status, monthly_price)
  values ('e1400000-0000-4000-8000-000000000014', 'Test Rest 2', 'test-rest-2', 'City', 'basico', 'ativo', 49.90)
  returning id into v_rest_id;
  insert into public.categories (restaurant_id, name)
  values (v_rest_id, 'Cat')
  returning id into v_cat_id;
  insert into public.products (restaurant_id, category_id, name, description, price, image, available, stock_qty, schedule)
  values (v_rest_id, v_cat_id, 'Test Prod', 'Desc', 10.00, '/img.jpg', true, 5, '[]'::jsonb)
  returning id, updated_at into v_prod_id, v_before;
  update public.products
     set price = 12.00, updated_at = '2000-01-01T00:00:00Z'
   where id = v_prod_id;
  select updated_at into v_after from public.products where id = v_prod_id;
  insert into _seo_probe values ('product', v_before, v_after);
end $$;

-- Trigger de updated_at: o valor forçado (2000-01-01) foi sobrescrito por
-- now() (= before). Sem o trigger, after ficaria em 2000 e a igualdade falharia.
select is(
  (select after_at from _seo_probe where kind = 'restaurant'),
  (select before_at from _seo_probe where kind = 'restaurant'),
  'trigger de updated_at força now() na loja'
);

select is(
  (select after_at from _seo_probe where kind = 'product'),
  (select before_at from _seo_probe where kind = 'product'),
  'trigger de updated_at força now() no produto'
);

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

-- anon can select (o built-in não tem overload com descrição - 3 args
-- dentro de ok(), senão o psql acusa "function does not exist" e derruba
-- a transação na última linha)
select ok(
  has_any_column_privilege('anon', 'public.seo_restaurants', 'select'),
  'anon can select seo_restaurants'
);
select ok(
  has_any_column_privilege('anon', 'public.seo_products', 'select'),
  'anon can select seo_products'
);

select * from finish();
rollback;
