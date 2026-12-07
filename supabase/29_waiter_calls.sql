-- 29. Chamar garçom e pedir a conta (Fase 1, item 3)
--
-- O cliente do QR chama o garçom ou pede a conta pelo cardápio; a equipe
-- atende no banner do painel. Regras do §3.3 do plano:
--
--   1. Tabela `waiter_calls`: loja, mesa, tipo ('waiter' | 'bill'), status
--      ('open' | 'attended'), criado, atendido e quem atendeu.
--   2. Criação SÓ pela RPC `waiter_call_create` — mesma régua dupla do
--      pedido: segredo do QR (`qr_secret`, migração 16) + sessão da mesa
--      (`_check_pin`; a linha em `table_pins` some em todo fechamento de
--      sessão, então é exatamente "sessão aberta"). Quem não tem o segredo
--      não chama.
--   3. No máximo UMA chamada aberta por mesa+tipo: índice único parcial +
--      retorno idempotente (toque repetido devolve a chamada existente,
--      sem duplicar) + corrida tratada por `unique_violation`. Intervalo
--      mínimo de 60s entre chamadas do mesmo tipo.
--   4. O painel lê via select direto (RLS de membro) e atende com um
--      update simples; o gatilho grava `attended_at` e `attended_by =
--      auth.uid()` — quem atendeu é decisão do servidor, não do payload.
--   5. O cliente lê o status pela RPC `table_waiter_calls` (mesma régua do
--      `table_orders`: segredo, sem pin). Anon NÃO ganha select da tabela
--      — e sem select a Realtime também não entrega evento para anon.
--
-- Reversão (drop na ordem inversa):
--   drop function private.table_waiter_calls(uuid, uuid);
--   drop function private.waiter_call_create(uuid, uuid, text, text);
--   drop trigger waiter_call_attended on public.waiter_calls;
--   drop function private.waiter_call_attended();
--   drop table public.waiter_calls;
--
-- Idempotente. ORDEM DE PUBLICAÇÃO: migração ANTES do front novo (sem ela
-- a tela do cliente esconde os botões — RPC ausente — e nada muda no fluxo
-- atual). Não precisa de passo manual de API: as RPCs ficam expostas junto
-- das demais funções do schema `private`.

-- ------------------------------------------------------------
-- 1. TABELA
--     Sem policy de insert/delete: só a RPC cria e ninguém apaga
--     (cascade da loja/mesa cuida da exclusão).
-- ------------------------------------------------------------
create table if not exists public.waiter_calls (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  table_id      uuid not null references public.restaurant_tables (id) on delete cascade,
  type          text not null,
  status        text not null default 'open',
  created_at    timestamptz not null default now(),
  attended_at   timestamptz,
  -- "quem atendeu": preenchido pelo gatilho com auth.uid() abaixo.
  attended_by   uuid references auth.users (id) on delete set null
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.waiter_calls'::regclass
       and conname = 'waiter_calls_type_check'
  ) then
    alter table public.waiter_calls
      add constraint waiter_calls_type_check check (type in ('waiter', 'bill'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.waiter_calls'::regclass
       and conname = 'waiter_calls_status_check'
  ) then
    alter table public.waiter_calls
      add constraint waiter_calls_status_check check (status in ('open', 'attended'));
  end if;
end $$;

-- Uma chamada aberta por mesa+tipo (o "toques repetidos não duplicam" do
-- plano). O filtro `where status = 'open'` deixa a mesa reabrir depois de
-- atender, e uma chamada waiter não bloqueia a de conta.
create unique index if not exists waiter_calls_one_open
  on public.waiter_calls (table_id, type)
  where status = 'open';

create index if not exists waiter_calls_restaurant
  on public.waiter_calls (restaurant_id, status, created_at);

-- Leitura da mesa (RPC do cliente) e o cooldown consultam por mesa+tipo
-- ordenando por created_at; o índice único parcial só cobre as abertas,
-- então este cobre as atendidas também (a tabela só cresce por cascade).
create index if not exists waiter_calls_table_type
  on public.waiter_calls (table_id, type, created_at);

-- ------------------------------------------------------------
-- 2. RLS — equipe lê e atende; cliente não lê nada direto.
-- ------------------------------------------------------------
alter table public.waiter_calls enable row level security;

drop policy if exists waiter_calls_select on public.waiter_calls;
create policy waiter_calls_select on public.waiter_calls
  for select to authenticated
  using (private.is_member(restaurant_id));

drop policy if exists waiter_calls_update on public.waiter_calls;
create policy waiter_calls_update on public.waiter_calls
  for update to authenticated
  using (private.is_member(restaurant_id))
  with check (private.is_member(restaurant_id));

-- Sem policy de insert para authenticated (só a RPC, security definer, cria)
-- e sem nenhuma policy para anon (leitura só pela RPC da mesa).

-- GRANTS — mesmo molde de 11:156 / 14:90 / 15:70: o Supabase concede ALL
-- por default a anon/authenticated em tabela nova, então revogamos tudo.
-- O painel (membro) fica só com select+update: ler o banner e marcar
-- atendido. anon não recebe NADA — sem select direto a Realtime também
-- não entrega evento para anon, e o cardápio do cliente lê o status
-- pelas RPCs security definer.
revoke all on public.waiter_calls from public, anon, authenticated;
grant select, update on public.waiter_calls to authenticated;

-- ------------------------------------------------------------
-- 3. GATILHO — attended_at/attended_by são do servidor.
--     O painel manda só {status: 'attended'}; o WHEN garante a transição
--     open → attended (regravar attended não re-carimba o atendimento).
-- ------------------------------------------------------------
create or replace function private.waiter_call_attended() returns trigger
language plpgsql
as $$
begin
  new.attended_at := now();
  new.attended_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists waiter_call_attended on public.waiter_calls;
create trigger waiter_call_attended
  before update on public.waiter_calls
  for each row
  when (old.status = 'open' and new.status = 'attended')
  execute function private.waiter_call_attended();

-- ------------------------------------------------------------
-- 4. RPC — criação (idempotente, com cooldown de 60s)
-- ------------------------------------------------------------
create or replace function private.waiter_call_create(
  p_table_id uuid,
  p_qr_key uuid,
  p_type text,
  p_pin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_active boolean;
  v_secret uuid;
  v_member boolean;
  v_check jsonb;
  v_open public.waiter_calls%rowtype;
  v_last timestamptz;
  v_id uuid;
  v_created timestamptz;
begin
  if p_type is distinct from 'waiter' and p_type is distinct from 'bill' then
    return jsonb_build_object('ok', false, 'error', 'invalid_type');
  end if;

  select restaurant_id, active, qr_secret
    into v_restaurant, v_active, v_secret
    from public.restaurant_tables where id = p_table_id;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  -- Equipe logada (painel testando o cardápio) pula as duas chaves —
  -- mesmo tratamento do create_order.
  v_member := private.is_member(v_restaurant);
  if not v_member then
    -- 1. Segredo do QR impresso (migração 16): quem não escaneou não chama.
    if p_qr_key is distinct from v_secret then
      return jsonb_build_object('ok', false, 'error', 'invalid_qr_key');
    end if;
    -- 2. Sessão da mesa: mesma rotina do pedido (a linha some no fecho).
    v_check := private._check_pin(p_table_id, p_pin);
    if coalesce(v_check ->> 'ok', 'false') <> 'true' then
      return v_check;
    end if;
  end if;

  -- Já tem chamada aberta desse tipo? Devolve ela (idempotente: toque
  -- repetido não duplica e o front nem precisa distinguir).
  select * into v_open
    from public.waiter_calls
   where table_id = p_table_id and type = p_type and status = 'open';
  if found then
    return jsonb_build_object('ok', true, 'already', true, 'call',
      jsonb_build_object('id', v_open.id, 'type', v_open.type,
                         'status', v_open.status, 'created_at', v_open.created_at));
  end if;

  -- Intervalo mínimo: 60s desde a ÚLTIMA chamada desse tipo (qualquer
  -- status) — segura "chamei, atendeu, chamei de novo" em sequência.
  select created_at into v_last
    from public.waiter_calls
   where table_id = p_table_id and type = p_type
   order by created_at desc
   limit 1;
  if v_last is not null and v_last > now() - interval '60 seconds' then
    return jsonb_build_object('ok', false, 'error', 'cooldown',
      'retry_after',
      greatest(1, ceil(extract(epoch from (v_last + interval '60 seconds' - now())))::int));
  end if;

  begin
    insert into public.waiter_calls (restaurant_id, table_id, type)
    values (v_restaurant, p_table_id, p_type)
    returning id, created_at into v_id, v_created;
  exception when unique_violation then
    -- Corrida: outro toque abriu entre a checagem e o insert. O índice
    -- único já garantiu a não-duplicação — devolve a vencedora.
    select * into v_open
      from public.waiter_calls
     where table_id = p_table_id and type = p_type and status = 'open';
    return jsonb_build_object('ok', true, 'already', true, 'call',
      jsonb_build_object('id', v_open.id, 'type', v_open.type,
                         'status', v_open.status, 'created_at', v_open.created_at));
  end;

  return jsonb_build_object('ok', true, 'already', false, 'call',
    jsonb_build_object('id', v_id, 'type', p_type, 'status', 'open',
                       'created_at', v_created));
end;
$$;

revoke all on function private.waiter_call_create(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function private.waiter_call_create(uuid, uuid, text, text)
  to anon, authenticated;

-- ------------------------------------------------------------
-- 5. RPC — status das chamadas da própria mesa (leitura do cliente)
--     Devolve, por tipo, a chamada mais recente: aberta (sempre) ou
--     atendida nos últimos 30 min (daí o front mostra "Atendido ✓" e
--     volta ao normal). Mesma régua do table_orders: segredo, sem pin.
-- ------------------------------------------------------------
create or replace function private.table_waiter_calls(
  p_table_id uuid,
  p_qr_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_active boolean;
  v_secret uuid;
begin
  select restaurant_id, active, qr_secret
    into v_restaurant, v_active, v_secret
    from public.restaurant_tables where id = p_table_id;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  if not private.is_member(v_restaurant) and p_qr_key is distinct from v_secret then
    return jsonb_build_object('ok', false, 'error', 'invalid_qr_key');
  end if;

  return jsonb_build_object('ok', true, 'calls', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'type', c.type,
        'status', c.status,
        'created_at', c.created_at,
        'attended_at', c.attended_at
      ) order by c.created_at desc)
    from (
      select distinct on (type) *
        from public.waiter_calls
       where table_id = p_table_id
         and (status = 'open' or attended_at > now() - interval '30 minutes')
       order by type, created_at desc
    ) c
  ), '[]'::jsonb));
end;
$$;

revoke all on function private.table_waiter_calls(uuid, uuid)
  from public, anon, authenticated;
grant execute on function private.table_waiter_calls(uuid, uuid)
  to anon, authenticated;

-- ------------------------------------------------------------
-- 6. REALTIME — o banner do painel recebe o INSERT/UPDATE na hora.
--     Só membros recebem eventos (a policy de select corta o anon), e o
--     cardápio do cliente nunca assina: ele lê pela RPC em polling.
-- ------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.waiter_calls;
exception
  when undefined_object then null;  -- publicação não existe (setup local)
  when duplicate_object then null;  -- já publicada (reexecução)
  when others then null;
end $$;

-- Fim do 29_waiter_calls.sql.
