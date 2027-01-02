-- Migração 49: Domínio próprio por restaurante (White-label para páginas públicas).
-- Permite que cada restaurante aponte cardapio.seurestaurante.com.br (ou domínio raiz)
-- via CNAME/A para a Vercel e sirva /, /delivery, /mesa/:n direto na raiz do seu domínio.

alter table public.restaurants
  add column if not exists custom_domain text,
  add column if not exists custom_domain_verified boolean not null default false,
  add column if not exists custom_domain_verified_at timestamptz;

create unique index if not exists restaurants_custom_domain_key
  on public.restaurants (lower(custom_domain))
  where custom_domain is not null and custom_domain <> '';

-- Resolução pública por hostname (usada pelo app quando o cliente acessa um domínio próprio).
-- Retorna apenas slug e nome (dados já públicos do cardápio).
create or replace function public.resolve_restaurant_by_domain(p_domain text)
returns table (slug text, name text)
language sql
security definer
set search_path = public
stable
as $$
  with normalized as (
    select lower(trim(regexp_replace(coalesce(p_domain, ''), '^https?://|/.*$|:.*$', '', 'g'))) as host
  )
  select r.slug, r.name
  from public.restaurants r, normalized n
  where n.host <> ''
    and r.custom_domain is not null
    and (
      lower(r.custom_domain) = n.host
      or (n.host like 'www.%' and lower(r.custom_domain) = substr(n.host, 5))
    )
  limit 1;
$$;

grant execute on function public.resolve_restaurant_by_domain(text) to anon, authenticated;

-- Atualização do domínio próprio pelo dono ou gerente do restaurante.
create or replace function public.set_restaurant_custom_domain(
  p_restaurant_id uuid,
  p_domain text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text;
begin
  if not private.is_member(p_restaurant_id, array['dono', 'gerente']) then
    return jsonb_build_object('ok', false, 'error', 'Sem permissão para alterar o domínio.');
  end if;

  v_clean := lower(trim(coalesce(p_domain, '')));
  v_clean := regexp_replace(v_clean, '^https?://', '');
  v_clean := regexp_replace(v_clean, '[/?#].*$', '');
  v_clean := regexp_replace(v_clean, ':\d+$', '');
  v_clean := regexp_replace(v_clean, '\.$', '');

  if v_clean = '' then
    update public.restaurants
    set custom_domain = null,
        custom_domain_verified = false,
        custom_domain_verified_at = null
    where id = p_restaurant_id;
    return jsonb_build_object('ok', true, 'domain', null, 'verified', false);
  end if;

  if v_clean !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' then
    return jsonb_build_object('ok', false, 'error', 'Informe um domínio válido (ex.: cardapio.seurestaurante.com.br).');
  end if;

  if v_clean in ('localhost', 'qrmesacardapio.com.br', 'www.qrmesacardapio.com.br')
     or v_clean like '%.vercel.app'
     or v_clean like '%.qrmesacardapio.com.br' then
    return jsonb_build_object('ok', false, 'error', 'Esse domínio é reservado da plataforma.');
  end if;

  if exists (
    select 1 from public.restaurants
    where lower(custom_domain) = v_clean
      and id <> p_restaurant_id
  ) then
    return jsonb_build_object('ok', false, 'error', 'Esse domínio já está sendo usado por outro restaurante.');
  end if;

  update public.restaurants
  set custom_domain = v_clean,
      custom_domain_verified = case when lower(coalesce(custom_domain, '')) = v_clean then custom_domain_verified else false end,
      custom_domain_verified_at = case when lower(coalesce(custom_domain, '')) = v_clean then custom_domain_verified_at else null end
  where id = p_restaurant_id;

  return jsonb_build_object('ok', true, 'domain', v_clean);
end;
$$;

grant execute on function public.set_restaurant_custom_domain(uuid, text) to authenticated;
