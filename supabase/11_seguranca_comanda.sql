-- ============================================================
-- QR Mesa Cardápio — 11_seguranca_comanda.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE: S8 — segurança anti-fraude e proteção de comanda.
--   1. Sessão da mesa em `restaurant_tables` (session_active/opened_by/opened_at)
--   2. Tabela `table_pins` (PIN de 4 dígitos + trava de 10 falhas)
--   3. `restaurants.security_settings jsonb` (GPS + régua de valor)
--   4. Flags em `orders` (gps_unverified / requires_confirmation / reason)
--   5. View `restaurants_public` passa a expor `security_settings` (D18)

--   6. Revoga o INSERT direto de orders/order_items/order_item_extras (D15)
--   7. `private._check_pin` + 4 RPCs `security definer` (D11)
--
-- Pode rodar mais de uma vez sem erro.
--
-- ORDEM OBRIGATÓRIA, NESTA SEQUÊNCIA:
--   1. Front novo publicado (banco sem esta migração → pedido sai pelos
--      3 inserts de sempre, tudo funcionando).
--   2. Settings → API → "Exposed schemas" → adicione o schema `private`
--      (passo manual; nenhum SQL consegue mudar o Data API).
--   3. Rodar ESTE arquivo.
--   O front antigo usa os 3 inserts diretos, então a migração nunca pode
--   chegar antes do front (item 1).
--
-- ⚠️ O item 2 ANTES do 3 não é opcional. O item 6 revoga o INSERT direto de
--    orders para `anon`, então com `private` fora do expose o QR não tem
--    como pedir: a RPC não aparece no Data API e o caminho legado foi
--    revogado. O fail-open (RPC inexistente → 3 inserts) só existe do lado
--    do banco VELHO — migração ainda não rodada. Ver PUBLICACAO.md §4.
--
-- Depende das migrações 01 → 10 (restaurants, restaurant_tables, orders,
-- order_items, order_item_extras, a view restaurants_public e private.is_member).
-- ============================================================

-- ------------------------------------------------------------
-- 1. SESSÃO DA MESA
--    `restaurant_tables` já está na publication de realtime, então abrir e
--    liberar a mesa chega em tempo real no aparelho do cliente e no Caixa
--    sem canal novo (D13). O PIN fica FORA daqui, em `table_pins`.
-- ------------------------------------------------------------
alter table public.restaurant_tables
  add column if not exists session_active    boolean not null default false,
  add column if not exists session_opened_by text    not null default '',
  add column if not exists session_opened_at timestamptz;

-- ------------------------------------------------------------
-- 2. SEGREDO DA MESA
--    Uma linha por mesa enquanto a sessão estiver aberta. `pin_code` em texto
--    puro (D12): a proteção é não ter policy de select para anon, e o Caixa
--    precisa exibir o código atual sem regenerar (o hash exigiria regenerar).
--    Fora da publication de realtime de propósito: o PIN nunca vira payload.
-- ------------------------------------------------------------
create table if not exists public.table_pins (
  table_id        uuid primary key references public.restaurant_tables (id) on delete cascade,
  pin_code        text not null check (pin_code ~ '^[0-9]{4}$'),
  failed_attempts int not null default 0,
  locked_at       timestamptz,
  created_at      timestamptz not null default now()
);

-- ------------------------------------------------------------
-- 3. CONFIGURAÇÕES DE SEGURANÇA
--    Mesmo molde de print_settings/theme/qr_style: 1 coluna jsonb, 1 tier na
--    cadeia de select (D14).
-- ------------------------------------------------------------
alter table public.restaurants
  add column if not exists security_settings jsonb not null default
    '{"requireGps": false, "latitude": null, "longitude": null,
      "maxDistanceMeters": 100, "highValueThreshold": 150}'::jsonb;

-- ------------------------------------------------------------
-- 4. ALERTA DE ALTO VALOR NO KDS (Módulo 3)
--    `requires_confirmation` trava o "Iniciar preparo" até o garçom validar;
--    `confirmation_reason` guarda as partes que valeram
--    (value / accumulated / gps, unidas por "+") porque o front não enxerga a
--    soma de 10 min da mesa e precisa distinguir um do outro.
-- ------------------------------------------------------------
alter table public.orders
  add column if not exists gps_unverified        boolean not null default false,
  add column if not exists requires_confirmation boolean not null default false,
  add column if not exists confirmation_reason   text    not null default '';

-- ------------------------------------------------------------
-- 5. VIEW PÚBLICA — expõe security_settings para o visitante do cardápio (D18).
--    O endereço já é público; a coordenada não acrescenta vazamento novo.
--    Coluna nova entra NO FIM (o Postgres só permite acrescentar no fim).
-- ------------------------------------------------------------
do $$
declare
  has_trial_ends_at boolean;
  view_sql text;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'restaurants'
      and column_name = 'trial_ends_at'
  ) into has_trial_ends_at;

  if has_trial_ends_at then
    view_sql := '
      create or replace view public.restaurants_public as
        select id, name, slug, city, logo_url, banner_url, theme_color, published,
               description, hours, address, phone, theme, security_settings
        from public.restaurants
        where status = ''ativo''
           or (status = ''teste'' and trial_ends_at > now());
    ';
  else
    view_sql := '
      create or replace view public.restaurants_public as
        select id, name, slug, city, logo_url, banner_url, theme_color, published,
               description, hours, address, phone, theme, security_settings
        from public.restaurants
        where status in (''ativo'', ''teste'');
    ';
  end if;

  execute view_sql;
end $$;

grant select on public.restaurants_public to anon;
grant select on public.restaurants_public to authenticated;

-- ------------------------------------------------------------
-- 6. RLS DE table_pins
--    Nenhuma policy para anon e nenhum grant para anon: o PIN é ilegível fora
--    da equipe (D12). A policy resolve o restaurante pela mesa (a linha não tem
--    restaurant_id).
-- ------------------------------------------------------------
alter table public.table_pins enable row level security;

drop policy if exists table_pins_read on public.table_pins;
create policy table_pins_read on public.table_pins
  for select to authenticated
  using (exists (
    select 1 from public.restaurant_tables t
    where t.id = table_pins.table_id
      and private.is_member(t.restaurant_id)
  ));

drop policy if exists table_pins_write on public.table_pins;
create policy table_pins_write on public.table_pins
  for all to authenticated
  using (exists (
    select 1 from public.restaurant_tables t
    where t.id = table_pins.table_id
      and private.is_member(t.restaurant_id)
  ))
  with check (exists (
    select 1 from public.restaurant_tables t
    where t.id = table_pins.table_id
      and private.is_member(t.restaurant_id)
  ));

revoke all on public.table_pins from anon, authenticated;
grant select, insert, update, delete on public.table_pins to authenticated;

-- Fora da publication: se algum setup automático chegar a colocar a tabela lá,
-- tiramos (o PIN não pode trafegar no payload de realtime — D11/D12).
do $$
begin
  alter publication supabase_realtime drop table public.table_pins;
exception
  when undefined_object then null;  -- publicação não existe (setup local)
  when others then null;            -- já fora da publicação
end $$;

-- ------------------------------------------------------------
-- 7. REVOGAÇÃO DO INSERT DIRETO (D15)
--    Fecha o furo de hoje (qualquer conta autenticada inseria pedido em
--    qualquer restaurante) e é o que faz o PIN ser enforced no banco, não só
--    na UI (D1). Daqui em diante só a RPC escreve pedido.
-- ------------------------------------------------------------
revoke insert on public.orders, public.order_items, public.order_item_extras
  from anon, authenticated;

-- ------------------------------------------------------------
-- 8. ROTINA PRIVADA DE PIN (sem grant: quem bate direto na create_order
--    também gasta tentativas, mas ninguém chama _check_pin por fora)
-- ------------------------------------------------------------
create or replace function private._check_pin(p_table_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.table_pins%rowtype;
  v_attempts int;
begin
  select * into v from public.table_pins where table_id = p_table_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no_session');
  end if;
  if v.locked_at is not null then
    return jsonb_build_object('ok', false, 'error', 'pin_locked');
  end if;
  if v.pin_code is distinct from p_pin then
    v_attempts := v.failed_attempts + 1;
    if v_attempts >= 10 then
      -- 10 erros tranca a mesa: o brute force vai de "1 requisição" para
      -- "10 e esperar o Caixa regenerar o PIN".
      update public.table_pins
         set failed_attempts = v_attempts, locked_at = now()
       where table_id = p_table_id;
      return jsonb_build_object('ok', false, 'error', 'pin_locked');
    end if;
    update public.table_pins set failed_attempts = v_attempts where table_id = p_table_id;
    return jsonb_build_object('ok', false, 'error', 'pin_invalid');
  end if;

  update public.table_pins set failed_attempts = 0 where table_id = p_table_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- ------------------------------------------------------------
-- 9. RPC — abrir mesa (atômica: dois aparelhos juntos → um recebe already_open)
--    Recebe slug do restaurante + número da mesa + PIN (opcional, gera se null).
-- ------------------------------------------------------------
create or replace function private.open_table_session(
  p_slug text,
  p_table_number integer,
  p_pin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant_id uuid;
  v_table_id uuid;
  v_active boolean;
  v_rows int;
  v_pin text;
begin
  -- Busca restaurante pelo slug
  select id into v_restaurant_id
  from public.restaurants
  where slug = p_slug;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'restaurant_not_found');
  end if;

  -- Busca mesa pelo número dentro do restaurante
  select id, active into v_table_id, v_active
  from public.restaurant_tables
  where restaurant_id = v_restaurant_id
    and number = p_table_number;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  -- Gera PIN se não veio
  v_pin := coalesce(p_pin, lpad(floor(random() * 10000)::text, 4, '0'));
  if v_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  -- Tenta inserir PIN (sessão aberta = linha em table_pins)
  insert into public.table_pins (table_id, pin_code)
  values (v_table_id, v_pin)
  on conflict (table_id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return jsonb_build_object('ok', false, 'error', 'already_open');
  end if;

  update public.restaurant_tables
     set session_active = true,
         session_opened_by = '',
         session_opened_at = now()
   where id = v_table_id;

  return jsonb_build_object('ok', true, 'pin', v_pin, 'table_number', p_table_number);
end;
$$;

-- ------------------------------------------------------------
-- 10. RPC — validar PIN
--     Sem `count_failure` de propósito: a função SEMPRE conta (via _check_pin).
--     O modal e a create_order passam pela mesma rotina.
-- ------------------------------------------------------------
create or replace function private.verify_table_pin(p_table_id uuid, p_pin text)
returns jsonb
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select private._check_pin(p_table_id, p_pin);
$$;

-- ------------------------------------------------------------
-- 11. RPC — liberar mesa (Liberar Mesa do Caixa + Fechar conta)
--     SECURITY DEFINER transborda a RLS, então a checagem de membro é feita
--     dentro da função (é o equivalente da policy que o spec pede).
-- ------------------------------------------------------------
create or replace function private.release_table_session(p_table_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
begin
  select restaurant_id into v_restaurant
    from public.restaurant_tables where id = p_table_id;
  if not found then
    return;                       -- mesa já não existe: no-op
  end if;
  if not private.is_member(v_restaurant) then
    raise exception 'Você não tem permissão para liberar esta mesa.'
      using errcode = '42501';
  end if;

  update public.restaurant_tables
     set session_active = false, session_opened_by = '', session_opened_at = null
   where id = p_table_id;
  delete from public.table_pins where table_id = p_table_id;
end;
$$;

-- ------------------------------------------------------------
-- 12. RPC — criar pedido (o caminho único do QR e do painel)
--     1. restaurant_id SEMPRE derivado da mesa (nunca vem do caller)
--     2. membro entra sem PIN; quem não é membro passa por _check_pin (gasta
--        tentativa em qualquer erro)
--     3. total do pedido + soma da mesa em 10 min (D9: pega o trote fatiado)
--     4. requires_confirmation só para pedido de cliente (D16)
--     5. insert de orders → order_items → order_item_extras; exceção vira
--        {ok:false, error} tratado (o trigger decrement_stock continua disparando)
-- ------------------------------------------------------------
create or replace function private.create_order(
  p_table_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_items jsonb,
  p_pin text,
  p_gps_unverified boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_active boolean;
  v_member boolean;
  v_check jsonb;
  v_total numeric := 0;
  v_recent numeric := 0;
  v_limit numeric := 0;
  v_reasons text[] := array[]::text[];
  v_requires boolean := false;
  v_order_id uuid;
  v_item_id uuid;
  v_elem jsonb;
  v_extra jsonb;
begin
  select restaurant_id, active into v_restaurant, v_active
    from public.restaurant_tables where id = p_table_id;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty_cart');
  end if;

  -- 2. PIN (D1): membro do restaurante (painel) entra sem PIN.
  v_member := private.is_member(v_restaurant);
  if not v_member then
    v_check := private._check_pin(p_table_id, p_pin);
    if coalesce(v_check ->> 'ok', 'false') <> 'true' then
      return v_check;
    end if;
  end if;

  -- 3. total do pedido (soma vinda do front) e soma da mesa em 10 minutos.
  select coalesce(sum(
           coalesce((item ->> 'unit_price')::numeric, 0)
           * coalesce((item ->> 'quantity')::int, 0)
         ), 0)
    into v_total
    from jsonb_array_elements(p_items) as item;

  select coalesce(sum(coalesce(oi.unit_price, 0) * coalesce(oi.quantity, 0)), 0)
    into v_recent
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
   where o.table_id = p_table_id
     and o.created_at > now() - interval '10 minutes';

  select coalesce((security_settings ->> 'highValueThreshold')::numeric, 0)
    into v_limit
    from public.restaurants where id = v_restaurant;
  if v_limit is null or v_limit <= 0 then
    v_limit := 0;                 -- D17: <= 0 desliga só a régua de valor
  end if;

  -- 4. Só pedido de cliente é flagrado (D16). Motivo guarda as partes que
  --    valeram, unidas por "+" (KDS separa e junta por " · ").
  if not v_member then
    if v_limit > 0 and v_total >= v_limit then
      v_reasons := v_reasons || 'value';
    end if;
    if v_limit > 0 and v_recent >= v_limit then
      v_reasons := v_reasons || 'accumulated';
    end if;
    if p_gps_unverified is true then
      v_reasons := v_reasons || 'gps';
    end if;
    v_requires := coalesce(array_length(v_reasons, 1), 0) > 0;
  end if;

  begin
    insert into public.orders (
      id, restaurant_id, table_id, customer_name, customer_phone, status,
      gps_unverified, requires_confirmation, confirmation_reason
    ) values (
      gen_random_uuid(), v_restaurant, p_table_id,
      coalesce(nullif(trim(p_customer_name), ''), 'Cliente'),
      nullif(trim(coalesce(p_customer_phone, '')), ''),
      'received',
      coalesce(p_gps_unverified, false),
      v_requires,
      array_to_string(v_reasons, '+')
    )
    returning id into v_order_id;

    for v_elem in select value from jsonb_array_elements(p_items) loop
      v_item_id := gen_random_uuid();
      insert into public.order_items (
        id, order_id, product_id, name, unit_price, quantity, note, doneness
      ) values (
        v_item_id,
        v_order_id,
        nullif(v_elem ->> 'product_id', '')::uuid,
        coalesce(nullif(v_elem ->> 'name', ''), 'Item'),
        coalesce((v_elem ->> 'unit_price')::numeric, 0),
        greatest(coalesce((v_elem ->> 'quantity')::int, 1), 1),
        coalesce(v_elem ->> 'note', ''),
        nullif(v_elem ->> 'doneness', '')
      );

      for v_extra in select value from jsonb_array_elements(
        case when jsonb_typeof(v_elem -> 'extras') = 'array'
             then (v_elem -> 'extras') else '[]'::jsonb end
      ) loop
        insert into public.order_item_extras (order_item_id, extra_id, name, price)
        values (
          v_item_id,
          nullif(v_extra ->> 'extra_id', '')::uuid,
          coalesce(nullif(v_extra ->> 'name', ''), 'Extra'),
          coalesce((v_extra ->> 'price')::numeric, 0)
        )
        on conflict (order_item_id, name) do nothing;
      end loop;
    end loop;
  exception
    when others then
      -- O trigger decrement_stock (07) levanta "Estoque insuficiente" e o
      -- rollback do bloco desfaz o pedido inteiro (nada de pedido pela metade).
      if sqlerrm like '%Estoque insuficiente%' then
        return jsonb_build_object('ok', false, 'error', 'stock');
      end if;
      return jsonb_build_object('ok', false, 'error', 'db');
  end;

  return jsonb_build_object('ok', true, 'order_id', v_order_id);
end;
$$;

-- ------------------------------------------------------------
-- 13. GRANTS
--     `_check_pin` fica SEM grant (rotina interna). As 4 RPCs viram pública
--     para anon/authenticated — é o front do QR que as chama.
-- ------------------------------------------------------------
revoke all on function private._check_pin(uuid, text) from public, anon, authenticated;
revoke all on function private.open_table_session(text, integer, text) from public, anon, authenticated;
revoke all on function private.verify_table_pin(uuid, text) from public, anon, authenticated;
revoke all on function private.release_table_session(uuid) from public, anon, authenticated;
revoke all on function private.create_order(uuid, text, text, jsonb, text, boolean)
  from public, anon, authenticated;

grant execute on function private.open_table_session(text, integer, text) to anon, authenticated;
grant execute on function private.verify_table_pin(uuid, text) to anon, authenticated;
grant execute on function private.release_table_session(uuid) to anon, authenticated;
grant execute on function private.create_order(uuid, text, text, jsonb, text, boolean)
  to anon, authenticated;

-- Fim do 11_seguranca_comanda.sql.
