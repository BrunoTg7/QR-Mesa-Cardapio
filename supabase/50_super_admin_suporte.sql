-- Migração 50: Modo Suporte Auditado para Super Admin.
-- Permite que usuários com app_metadata.role = 'super_admin' abram o painel
-- de qualquer restaurante pelo /super-admin com acesso completo (via RLS),
-- registrando cada entrada em admin_support_logs para transparência e auditoria.

create table if not exists public.admin_support_logs (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references auth.users(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists admin_support_logs_restaurant_idx
  on public.admin_support_logs (restaurant_id, created_at desc);

alter table public.admin_support_logs enable row level security;

drop policy if exists "admin_support_logs_select" on public.admin_support_logs;
create policy "admin_support_logs_select" on public.admin_support_logs
  for select using (
    private.is_super_admin()
    or private.is_owner(restaurant_id)
  );

drop policy if exists "admin_support_logs_insert" on public.admin_support_logs;
create policy "admin_support_logs_insert" on public.admin_support_logs
  for insert with check (
    private.is_super_admin()
    and admin_user_id = auth.uid()
  );

-- RPC para registrar cada acesso de suporte do super_admin.
create or replace function public.log_admin_support_access(p_restaurant_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not private.is_super_admin() then
    raise exception 'Acesso negado: apenas super_admin pode registrar suporte.';
  end if;
  insert into public.admin_support_logs (admin_user_id, restaurant_id)
  values (auth.uid(), p_restaurant_id);
end;
$$;

grant execute on function public.log_admin_support_access(uuid) to authenticated;

-- Atualiza private.is_member para incluir super_admin em todas as policies
-- de operação dos restaurantes (com auditoria em admin_support_logs).
create or replace function private.is_member(p_restaurant_id uuid, p_roles text[] default null)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select private.is_super_admin()
  or exists (
    select 1
    from public.restaurant_members m
    where m.restaurant_id = p_restaurant_id
      and m.user_id = auth.uid()
      and (p_roles is null or m.role = any (p_roles))
  );
$$;
