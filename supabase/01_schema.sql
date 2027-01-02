-- ============================================================
-- QR Mesa Cardápio - 01_schema.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Único arquivo: schema de produção (multi-tenant).
-- O cadastro pelo site dispara o trigger handle_new_user, que cria
-- perfil + restaurante + equipe. Categorias e mesas são criadas pelo
-- próprio restaurante no painel (nada é pré-populado).
-- A página de demonstração (/cardapio/casa-do-patio e /mesa/4) usa
-- dados estáticos do front (src/data.ts) e não passa pelo banco.
-- Ordem importa: tabelas → helpers → RLS → policies → grants → realtime
-- ============================================================

create extension if not exists pgcrypto;

-- Schema privado: precisa existir ANTES das funções privadas (é criado
-- aqui porque o trigger handle_new_user já é "private" na linha seguinte).
create schema if not exists private;

-- ------------------------------------------------------------
-- TABELAS
-- ------------------------------------------------------------

-- 1. Restaurante = tenant (loja) de uma empresa real.
--    Identidade visual + publicação do cardápio moram aqui.
create table if not exists public.restaurants (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid references auth.users (id) on delete set null,
  name          text not null,
  slug          text not null unique,
  city          text,
  plan          text not null default 'basico' check (plan in ('basico', 'profissional')),
  status        text not null default 'teste' check (status in ('ativo', 'teste', 'inadimplente')),
  monthly_price numeric(10, 2) not null default 0 check (monthly_price >= 0),
  logo_url      text not null default '',
  banner_url    text not null default '',
  theme_color   text not null default '#1e4433',
  qr_style      jsonb,
  published     boolean not null default false,
  created_at    timestamptz not null default now()
);

-- 2. Equipe do restaurante (é daqui que saem as permissões por função)
create table if not exists public.restaurant_members (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  role          text not null check (role in ('dono', 'gerente', 'cozinha', 'caixa')),
  created_at    timestamptz not null default now(),
  primary key (restaurant_id, user_id)
);

-- 3. Mesas (é o número que aparece no QR: /cardapio/:slug/mesa/:number)
create table if not exists public.restaurant_tables (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  number        int not null check (number > 0),
  seats         int not null default 4 check (seats > 0),
  location      text not null default '',
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (restaurant_id, number)
);

-- 4. Categorias do cardápio (FK no produto no lugar da string solta)
create table if not exists public.categories (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name          text not null,
  position      int not null default 0,
  created_at    timestamptz not null default now(),
  unique (restaurant_id, name)
);

-- 5. Produtos (itens do cardápio)
create table if not exists public.products (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  category_id   uuid not null references public.categories (id) on delete restrict,
  name          text not null,
  description   text not null default '',
  price         numeric(10, 2) not null check (price >= 0),
  image         text not null default '',
  popular       boolean not null default false,
  available     boolean not null default true,
  position      int not null default 0,
  created_at    timestamptz not null default now()
);

-- 6. Catálogo de adicionais (Bacon extra R$ 6, ...)
create table if not exists public.product_extras (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name          text not null,
  price         numeric(10, 2) not null check (price >= 0),
  available     boolean not null default true,
  unique (restaurant_id, name)
);

-- Sequência do número de exibição do pedido (#1048)
create sequence if not exists public.order_number_seq;

-- 7. Pedidos (comanda). Nunca são apagados: pagamento vira status 'paid'
--    table_id = restrict (não cascade): apagar mesa com histórico é bloqueado,
--    a mesa aposentada vira active = false.
create table if not exists public.orders (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  table_id       uuid not null references public.restaurant_tables (id) on delete restrict,
  order_number   int not null default nextval('public.order_number_seq'),
  customer_name  text not null,
  customer_phone text,
  status         text not null default 'received'
                 check (status in ('received', 'preparing', 'ready', 'paid', 'cancelled')),
  created_at     timestamptz not null default now(),
  paid_at        timestamptz
);

-- 8. Itens do pedido (name/unit_price = snapshot do momento do pedido)
create table if not exists public.order_items (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  name       text not null,
  unit_price numeric(10, 2) not null check (unit_price >= 0),
  quantity   int not null check (quantity >= 1),
  note       text not null default '',
  doneness   text check (doneness is null or doneness in ('Mal passado', 'Ao ponto', 'Bem passado'))
);

-- 9. Adicionais de cada item (snapshot de nome e preço)
create table if not exists public.order_item_extras (
  order_item_id uuid not null references public.order_items (id) on delete cascade,
  extra_id      uuid references public.product_extras (id) on delete set null,
  name          text not null,
  price         numeric(10, 2) not null check (price >= 0),
  primary key (order_item_id, name)
);

-- 10. Fechamento de comanda (histórico financeiro - sem delete; o app só
--     apagava. table_id = restrict pelo mesmo motivo de orders)
create table if not exists public.bills (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  table_id      uuid not null references public.restaurant_tables (id) on delete restrict,
  scope         text not null default 'mesa' check (scope in ('mesa', 'pessoa')),
  customer_name text,
  total         numeric(10, 2) not null default 0 check (total >= 0),
  closed_by     uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now()
);

-- 11. Perfil público da conta (nome/e-mail) - criado por trigger no signup
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text,
  name       text,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- ÍNDICES
-- ------------------------------------------------------------
create index if not exists idx_restaurants_owner        on public.restaurants (owner_id);
create index if not exists idx_members_user             on public.restaurant_members (user_id);
create index if not exists idx_tables_restaurant        on public.restaurant_tables (restaurant_id, number);
create index if not exists idx_categories_restaurant    on public.categories (restaurant_id, position);
create index if not exists idx_products_restaurant      on public.products (restaurant_id, available, position);
create index if not exists idx_products_category        on public.products (category_id);
create index if not exists idx_orders_restaurant_status on public.orders (restaurant_id, status);
create index if not exists idx_orders_restaurant_created on public.orders (restaurant_id, created_at desc);
create index if not exists idx_orders_table             on public.orders (table_id, status);
create index if not exists idx_order_items_order        on public.order_items (order_id);
create index if not exists idx_bills_restaurant_created on public.bills (restaurant_id, created_at desc);

-- ------------------------------------------------------------
-- GATILHO DE CADASTRO - roda no signup do Supabase Auth:
-- cria o perfil, o restaurante do usuário (se ele informou nome)
-- e a membership de dono. NÃO cria categorias nem mesas: o restaurante
-- monta o próprio cardápio no painel (passo a passo "Meu cardápio").
-- Assim nenhum cliente precisa de permissão especial pra montar a
-- própria loja: tudo acontece com o papel de postgres (definer).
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

    -- slug único: casa-do-patio, casa-do-patio-2, ...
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
-- HELPERS DE AUTORIZAÇÃO (schema privado = fora da API pública;
-- security definer quebra o ciclo de recursão entre policies)
-- ------------------------------------------------------------
create or replace function private.is_member(p_restaurant_id uuid, p_roles text[] default null)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.restaurant_members m
    where m.restaurant_id = p_restaurant_id
      and m.user_id = auth.uid()
      and (p_roles is null or m.role = any (p_roles))
  );
$$;

create or replace function private.is_owner(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.restaurants r
    where r.id = p_restaurant_id
      and r.owner_id = auth.uid()
  );
$$;

-- Super admin = claim em app_metadata (editável só pelo dashboard/service_role,
-- nunca pelo usuário - por isso é seguro usar em policy)
create or replace function private.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin';
$$;

revoke all on function private.is_member(uuid, text[]) from public;
revoke all on function private.is_owner(uuid) from public;
revoke all on function private.is_super_admin() from public;
grant usage on schema private to anon, authenticated;
grant execute on function private.is_member(uuid, text[]) to anon, authenticated;
grant execute on function private.is_owner(uuid) to anon, authenticated;
grant execute on function private.is_super_admin() to authenticated;

-- ------------------------------------------------------------
-- RLS - habilita em TODAS as tabelas
-- ------------------------------------------------------------
alter table public.restaurants        enable row level security;
alter table public.restaurant_members enable row level security;
alter table public.restaurant_tables  enable row level security;
alter table public.categories         enable row level security;
alter table public.products           enable row level security;
alter table public.product_extras     enable row level security;
alter table public.orders             enable row level security;
alter table public.order_items        enable row level security;
alter table public.order_item_extras  enable row level security;
alter table public.bills              enable row level security;
alter table public.profiles           enable row level security;

-- ------------------------------------------------------------
-- POLICIES
-- ------------------------------------------------------------

-- restaurants: dono, membros e super admin veem; dono e gerente editam
-- (identidade, tema e publicação do cardápio); super admin pode mudar
-- status/assinatura de qualquer um
drop policy if exists restaurants_select on public.restaurants;
create policy restaurants_select on public.restaurants
  for select to authenticated
  using (owner_id = auth.uid() or private.is_member(id) or private.is_super_admin());

drop policy if exists restaurants_insert on public.restaurants;
create policy restaurants_insert on public.restaurants
  for insert to authenticated
  with check (owner_id = auth.uid());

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

drop policy if exists restaurants_delete on public.restaurants;
create policy restaurants_delete on public.restaurants
  for delete to authenticated
  using (owner_id = auth.uid());

-- profiles: diretório de contas (o dono procura colegas por e-mail
-- pra adicionar na equipe). Só contas autenticadas enxergam.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (true);

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- restaurant_members: cada um vê a própria entrada; dono e gerente veem a
-- equipe inteira (o Manager exibe a lista); só dono escreve.
-- (signup = dono cria o restaurante e insere a própria membership)
drop policy if exists members_select on public.restaurant_members;
create policy members_select on public.restaurant_members
  for select to authenticated
  using (
    user_id = auth.uid()
    or private.is_owner(restaurant_id)
    or private.is_member(restaurant_id, array['dono', 'gerente'])
  );

drop policy if exists members_insert on public.restaurant_members;
create policy members_insert on public.restaurant_members
  for insert to authenticated
  with check (private.is_owner(restaurant_id));

drop policy if exists members_update on public.restaurant_members;
create policy members_update on public.restaurant_members
  for update to authenticated
  using (private.is_owner(restaurant_id))
  with check (private.is_owner(restaurant_id));

drop policy if exists members_delete on public.restaurant_members;
create policy members_delete on public.restaurant_members
  for delete to authenticated
  using (private.is_owner(restaurant_id));

-- restaurant_tables: mesa ativa é pública (menu/QR); gestão = dono/gerente/caixa
drop policy if exists tables_select on public.restaurant_tables;
create policy tables_select on public.restaurant_tables
  for select to anon, authenticated
  using (active = true or private.is_member(restaurant_id));

drop policy if exists tables_write on public.restaurant_tables;
create policy tables_write on public.restaurant_tables
  for insert to authenticated
  with check (private.is_member(restaurant_id, array['dono', 'gerente', 'caixa']));

drop policy if exists tables_update on public.restaurant_tables;
create policy tables_update on public.restaurant_tables
  for update to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente', 'caixa']))
  with check (private.is_member(restaurant_id, array['dono', 'gerente', 'caixa']));

drop policy if exists tables_delete on public.restaurant_tables;
create policy tables_delete on public.restaurant_tables
  for delete to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente', 'caixa']));

-- categories: leitura pública; escrita = dono/gerente (Manager)
drop policy if exists categories_select on public.categories;
create policy categories_select on public.categories
  for select to anon, authenticated
  using (true);

drop policy if exists categories_insert on public.categories;
create policy categories_insert on public.categories
  for insert to authenticated
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

drop policy if exists categories_update on public.categories;
create policy categories_update on public.categories
  for update to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente']))
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

drop policy if exists categories_delete on public.categories;
create policy categories_delete on public.categories
  for delete to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente']));

-- products: público só vê 'available'; membro vê tudo; escrita = dono/gerente
drop policy if exists products_select on public.products;
create policy products_select on public.products
  for select to anon, authenticated
  using (available = true or private.is_member(restaurant_id));

drop policy if exists products_insert on public.products;
create policy products_insert on public.products
  for insert to authenticated
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

drop policy if exists products_update on public.products;
create policy products_update on public.products
  for update to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente']))
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

drop policy if exists products_delete on public.products;
create policy products_delete on public.products
  for delete to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente']));

-- product_extras: mesma lógica dos produtos
drop policy if exists extras_select on public.product_extras;
create policy extras_select on public.product_extras
  for select to anon, authenticated
  using (available = true or private.is_member(restaurant_id));

drop policy if exists extras_insert on public.product_extras;
create policy extras_insert on public.product_extras
  for insert to authenticated
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

drop policy if exists extras_update on public.product_extras;
create policy extras_update on public.product_extras
  for update to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente']))
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

drop policy if exists extras_delete on public.product_extras;
create policy extras_delete on public.product_extras
  for delete to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente']));

-- orders:
--   SELECT = membro do restaurante OU comanda de mesa ativa (cliente do QR vê o status)
--   INSERT = só via mesa que pertence AO MESMO restaurante e está ativa
--            (vale pra anon e pra membro logado - impede apontar mesa de outro tenant)
--   UPDATE = só membro muda status (cozinha/caixa)
--   DELETE = NÃO existe policy nem grant → histórico nunca some
drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders
  for select to anon, authenticated
  using (
    private.is_member(restaurant_id)
    or exists (
      select 1 from public.restaurant_tables t
      where t.id = table_id and t.active = true
    )
  );

drop policy if exists orders_insert on public.orders;
create policy orders_insert on public.orders
  for insert to anon, authenticated
  with check (
    exists (
      select 1 from public.restaurant_tables t
      where t.id = table_id
        and t.restaurant_id = orders.restaurant_id
        and t.active = true
    )
  );

drop policy if exists orders_update on public.orders;
create policy orders_update on public.orders
  for update to authenticated
  using (private.is_member(restaurant_id))
  with check (private.is_member(restaurant_id));

-- order_items: visível/inserível se o pedido-pai for visível para quem pergunta
-- (a subquery em orders respeita a RLS de orders automaticamente)
drop policy if exists order_items_select on public.order_items;
create policy order_items_select on public.order_items
  for select to anon, authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));

drop policy if exists order_items_insert on public.order_items;
create policy order_items_insert on public.order_items
  for insert to anon, authenticated
  with check (
    exists (
      select 1 from public.orders o
      where o.id = order_id
        and o.status = 'received'
        and o.created_at > now() - interval '30 minutes'
    )
  );

-- order_item_extras: segue a visibilidade do item-pai
drop policy if exists item_extras_select on public.order_item_extras;
create policy item_extras_select on public.order_item_extras
  for select to anon, authenticated
  using (exists (select 1 from public.order_items oi where oi.id = order_item_id));

drop policy if exists item_extras_insert on public.order_item_extras;
create policy item_extras_insert on public.order_item_extras
  for insert to anon, authenticated
  with check (exists (select 1 from public.order_items oi where oi.id = order_item_id));

-- bills: histórico financeiro. Fechar conta = dono/gerente/caixa; sem delete.
drop policy if exists bills_select on public.bills;
create policy bills_select on public.bills
  for select to authenticated
  using (private.is_member(restaurant_id));

drop policy if exists bills_insert on public.bills;
create policy bills_insert on public.bills
  for insert to authenticated
  with check (private.is_member(restaurant_id, array['dono', 'gerente', 'caixa']));

drop policy if exists bills_update on public.bills;
create policy bills_update on public.bills
  for update to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente']))
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

-- ------------------------------------------------------------
-- VIEW PÚBLICA DA MARCA (menu mostra nome, cidade, logo, banner e cor)
-- Roda como dono de verdade: expõe só colunas públicas de restaurantes
-- 'ativo' e 'teste' (trial precisa de cardápio/QR funcionando);
-- inadimplente fica oculto. A tabela restaurants continua bloqueada
-- para anon.
-- `published` é exposto (e NÃO filtra a linha): o cardápio ainda não
-- publicado mostra a tela "em construção" em vez de virar 404 - o QR
-- impresso na mesa nunca quebra.
-- ------------------------------------------------------------
create or replace view public.restaurants_public as
  select id, name, slug, city, logo_url, banner_url, theme_color, published
  from public.restaurants
  where status in ('ativo', 'teste');

-- ------------------------------------------------------------
-- GRANTS - a Data API só entrega o que está aqui (e a RLS filtra linhas)
-- ------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- anon: ler cardápio + criar/ler pedido pelo QR
grant select on public.restaurants_public to anon;
grant select on public.restaurant_tables, public.categories,
               public.products, public.product_extras to anon;
grant select, insert on public.orders to anon;
grant select, insert on public.order_items to anon;
grant select, insert on public.order_item_extras to anon;
grant usage on sequence public.order_number_seq to anon;

-- authenticated: CRUD conforme as policies acima (sem delete de orders/items/bills)
grant select on public.restaurants_public to authenticated;
grant select, insert, update, delete on public.restaurants        to authenticated;
grant select, insert, update, delete on public.restaurant_members to authenticated;
grant select, insert, update, delete on public.restaurant_tables  to authenticated;
grant select, insert, update, delete on public.categories         to authenticated;
grant select, insert, update, delete on public.products           to authenticated;
grant select, insert, update, delete on public.product_extras     to authenticated;
grant select, insert, update        on public.orders              to authenticated;
grant select, insert                on public.order_items         to authenticated;
grant select, insert                on public.order_item_extras   to authenticated;
grant select, insert, update        on public.bills               to authenticated;
grant select, update                on public.profiles            to authenticated;
grant usage on sequence public.order_number_seq to authenticated;

-- ------------------------------------------------------------
-- REALTIME - substitui o BroadcastChannel "mesa-demo" do app
-- ------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'public.orders',
    'public.products',
    'public.restaurant_tables',
    'public.categories'
  ] loop
    begin
      execute format('alter publication supabase_realtime add table %s', t);
    exception
      when duplicate_object then null;  -- já está na publicação
      when undefined_object then null;  -- publicação não existe (setup local)
    end;
  end loop;
end $$;

-- ------------------------------------------------------------
-- STORAGE - bucket público "assets" (logo, banner e fotos de produto)
-- Caminho: {restaurant_id}/{arquivo} - a policy confere a 1ª pasta,
-- então cada membro só grava na pasta do próprio restaurante.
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

-- Fim do 01_schema.sql.
--
-- DEPOIS DE RODAR (setup único do super admin):
-- 1. Crie sua conta pelo site (/cadastro) e confirme o e-mail.
-- 2. No SQL Editor, promova a conta:
--      update auth.users
--      set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
--                              || '{"role":"super_admin"}'::jsonb
--      where email = 'seu@email.com';
--    O JWT antigo só carrega o claim novo depois do refresh/relogin.
