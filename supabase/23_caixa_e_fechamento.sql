-- 23. Caixa do dia (fechamento de caixa) - página Fechamento & pagamentos
--
-- A página de fechamento já cobre contas, rateio, descontos, taxa, gorjeta,
-- cupom e recebimentos (tudo sobre `bills` / `payment_transactions`, migração
-- 14). O que faltava para um restaurante era o CAIXA DO DIA:
--
--   cash_sessions  - uma sessão por caixa aberto (fundo de troco, abertura,
--                    fechamento com conferência do dinheiro contado).
--   cash_movements - sangria (retirada) e suprimento (entrada de troco).
--
-- Regras:
--   1. Só pode existir UMA sessão aberta por loja (índice único parcial).
--   2. Escrita somente pelas RPCs `security definer`; a equipe lê por RLS.
--   3. O "esperado em dinheiro" é calculado no servidor:
--        fundo de troco
--        + recebimentos aprovados em DINHEIRO durante a sessão
--        − sangrias
--        + suprimentos
--      Cartão/Pix/vale entram nos totais por forma, mas não no esperado
--      em espécie.
--   4. A diferença (contado − esperado) fica gravada na sessão fechada.
--
-- Deploy: front primeiro (a página degrada sem esta migração), depois este
-- arquivo, depois habilitar em Settings -> API -> Functions:
--   open_cash_session, register_cash_movement, close_cash_session, cash_summary
--
-- Idempotente: reexecutar recria tabelas/políticas/RPCs sem erro.

begin;

-- ------------------------------------------------------------
-- 1. SESSÕES DE CAIXA
-- ------------------------------------------------------------
create table if not exists public.cash_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  status text not null default 'aberta' check (status in ('aberta', 'fechada')),
  opened_by uuid references auth.users (id) on delete set null,
  opened_at timestamptz not null default now(),
  opening_amount numeric(10, 2) not null default 0 check (opening_amount >= 0),
  closed_by uuid references auth.users (id) on delete set null,
  closed_at timestamptz,
  counted_amount numeric(10, 2) check (counted_amount >= 0),
  expected_amount numeric(10, 2),
  difference numeric(10, 2),
  notes text
);

-- Um caixa aberto por loja: a segunda tentativa de abrir vira `already_open`.
create unique index if not exists uq_cash_session_open
  on public.cash_sessions (restaurant_id)
  where status = 'aberta';

create index if not exists idx_cash_session_restaurant
  on public.cash_sessions (restaurant_id, opened_at desc);

-- ------------------------------------------------------------
-- 2. MOVIMENTOS DE CAIXA (sangria / suprimento)
-- ------------------------------------------------------------
create table if not exists public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  session_id uuid not null references public.cash_sessions (id) on delete cascade,
  kind text not null check (kind in ('sangria', 'suprimento')),
  amount numeric(10, 2) not null check (amount > 0),
  reason text not null default '',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_cash_movement_session
  on public.cash_movements (session_id, created_at desc);

-- ------------------------------------------------------------
-- 3. RLS - leitura para a equipe; escrita só pelas RPCs (definer)
-- ------------------------------------------------------------
alter table public.cash_sessions enable row level security;
alter table public.cash_movements enable row level security;

drop policy if exists cash_sessions_select on public.cash_sessions;
create policy cash_sessions_select on public.cash_sessions
  for select to authenticated
  using (private.is_member(restaurant_id));

drop policy if exists cash_movements_select on public.cash_movements;
create policy cash_movements_select on public.cash_movements
  for select to authenticated
  using (private.is_member(restaurant_id));

revoke all on public.cash_sessions from anon, authenticated;
revoke all on public.cash_movements from anon, authenticated;
grant select on public.cash_sessions to authenticated;
grant select on public.cash_movements to authenticated;

-- ------------------------------------------------------------
-- 4. TOTAIS DA SESSÃO (interno - chamado pelas RPCs com gate)
--    Devolve null quando a sessão não existe.
-- ------------------------------------------------------------
create or replace function private._cash_totals(p_session uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_s public.cash_sessions%rowtype;
  v_from timestamptz;
  v_to timestamptz;
  v_by_method jsonb := '{}'::jsonb;
  v_total numeric := 0;
  v_cash numeric := 0;
  v_bills bigint := 0;
  v_sangria numeric := 0;
  v_suprimento numeric := 0;
  v_expected numeric := 0;
  v_movements jsonb := '[]'::jsonb;
begin
  select * into v_s from public.cash_sessions where id = p_session;
  if not found then
    return null;
  end if;

  v_from := v_s.opened_at;
  v_to := coalesce(v_s.closed_at, now());

  select
    coalesce(jsonb_object_agg(method, total), '{}'::jsonb),
    coalesce(sum(total), 0),
    coalesce(sum(total) filter (where method = 'cash'), 0)
  into v_by_method, v_total, v_cash
  from (
    select method, round(sum(amount), 2) as total
      from public.payment_transactions
     where restaurant_id = v_s.restaurant_id
       and status = 'approved'
       and created_at >= v_from
       and created_at <= v_to
     group by method
  ) m;

  select count(distinct bill_id)
    into v_bills
    from public.payment_transactions
   where restaurant_id = v_s.restaurant_id
     and status = 'approved'
     and created_at >= v_from
     and created_at <= v_to;

  select
    coalesce(sum(amount) filter (where kind = 'sangria'), 0),
    coalesce(sum(amount) filter (where kind = 'suprimento'), 0)
  into v_sangria, v_suprimento
  from public.cash_movements
  where session_id = p_session;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'kind', kind,
        'amount', amount,
        'reason', reason,
        'created_at', created_at,
        'created_by', created_by
      ) order by created_at desc
    ),
    '[]'::jsonb
  )
  into v_movements
  from public.cash_movements
  where session_id = p_session;

  v_expected := round(v_s.opening_amount + v_cash - v_sangria + v_suprimento, 2);

  return jsonb_build_object(
    'session', jsonb_build_object(
      'id', v_s.id,
      'status', v_s.status,
      'opened_at', v_s.opened_at,
      'closed_at', v_s.closed_at,
      'opening_amount', v_s.opening_amount,
      'counted_amount', v_s.counted_amount,
      'expected_amount', v_s.expected_amount,
      'difference', v_s.difference,
      'notes', v_s.notes
    ),
    'by_method', v_by_method,
    'total', v_total,
    'cash', v_cash,
    'bills', v_bills,
    'sangrias', v_sangria,
    'suprimentos', v_suprimento,
    'expected_cash', v_expected,
    'movements', v_movements
  );
end;
$$;

revoke all on function private._cash_totals(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 5. RPC - ABRIR CAIXA
-- ------------------------------------------------------------
create or replace function private.open_cash_session(
  p_restaurant uuid,
  p_amount numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_at timestamptz;
begin
  if auth.uid() is null
     or not private.is_member(p_restaurant, array['dono', 'gerente', 'caixa']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if p_amount is null or p_amount < 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_amount');
  end if;

  begin
    insert into public.cash_sessions (restaurant_id, opened_by, opening_amount)
    values (p_restaurant, auth.uid(), round(p_amount, 2))
    returning id, opened_at into v_id, v_at;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'already_open');
  end;

  return jsonb_build_object(
    'ok', true,
    'session_id', v_id,
    'opened_at', v_at,
    'opening_amount', round(p_amount, 2)
  );
end;
$$;

-- ------------------------------------------------------------
-- 6. RPC - SANGRIA / SUPRIMENTO
-- ------------------------------------------------------------
create or replace function private.register_cash_movement(
  p_session uuid,
  p_kind text,
  p_amount numeric,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_s public.cash_sessions%rowtype;
  v_id uuid;
begin
  select * into v_s from public.cash_sessions where id = p_session;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'session_not_found');
  end if;

  if not private.is_member(v_s.restaurant_id, array['dono', 'gerente', 'caixa']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if v_s.status <> 'aberta' then
    return jsonb_build_object('ok', false, 'error', 'session_closed');
  end if;

  if p_kind is null or p_kind not in ('sangria', 'suprimento') then
    return jsonb_build_object('ok', false, 'error', 'invalid_kind');
  end if;

  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_amount');
  end if;

  insert into public.cash_movements (
    restaurant_id, session_id, kind, amount, reason, created_by
  ) values (
    v_s.restaurant_id, p_session, p_kind, round(p_amount, 2),
    coalesce(trim(p_reason), ''), auth.uid()
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'movement_id', v_id);
end;
$$;

-- ------------------------------------------------------------
-- 7. RPC - RESUMO DA SESSÃO (polling da página)
-- ------------------------------------------------------------
create or replace function private.cash_summary(p_session uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_s public.cash_sessions%rowtype;
  v_totals jsonb;
begin
  select * into v_s from public.cash_sessions where id = p_session;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'session_not_found');
  end if;

  if not private.is_member(v_s.restaurant_id, array['dono', 'gerente', 'caixa']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  v_totals := private._cash_totals(p_session);
  return v_totals || jsonb_build_object('ok', true);
end;
$$;

-- ------------------------------------------------------------
-- 8. RPC - FECHAR CAIXA (conferência do dinheiro)
-- ------------------------------------------------------------
create or replace function private.close_cash_session(
  p_session uuid,
  p_counted numeric,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_s public.cash_sessions%rowtype;
  v_totals jsonb;
  v_expected numeric;
  v_difference numeric;
begin
  select * into v_s from public.cash_sessions where id = p_session for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'session_not_found');
  end if;

  if not private.is_member(v_s.restaurant_id, array['dono', 'gerente', 'caixa']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if v_s.status <> 'aberta' then
    return jsonb_build_object('ok', false, 'error', 'session_closed');
  end if;

  if p_counted is null or p_counted < 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_amount');
  end if;

  v_totals := private._cash_totals(p_session);
  v_expected := (v_totals ->> 'expected_cash')::numeric;
  v_difference := round(round(p_counted, 2) - v_expected, 2);

  update public.cash_sessions
     set status = 'fechada',
         closed_at = now(),
         closed_by = auth.uid(),
         counted_amount = round(p_counted, 2),
         expected_amount = v_expected,
         difference = v_difference,
         notes = nullif(trim(coalesce(p_notes, '')), '')
   where id = p_session;

  return v_totals || jsonb_build_object(
    'ok', true,
    'counted', round(p_counted, 2),
    'expected_cash', v_expected,
    'difference', v_difference
  );
end;
$$;

-- ------------------------------------------------------------
-- 9. Grants (mesmo molde das migrações 20/21): só authenticated.
--    Habilitar as 4 funções em Settings -> API -> Functions.
-- ------------------------------------------------------------
revoke all on function private.open_cash_session(uuid, numeric) from public, anon, authenticated;
revoke all on function private.register_cash_movement(uuid, text, numeric, text) from public, anon, authenticated;
revoke all on function private.close_cash_session(uuid, numeric, text) from public, anon, authenticated;
revoke all on function private.cash_summary(uuid) from public, anon, authenticated;

grant execute on function private.open_cash_session(uuid, numeric) to authenticated;
grant execute on function private.register_cash_movement(uuid, text, numeric, text) to authenticated;
grant execute on function private.close_cash_session(uuid, numeric, text) to authenticated;
grant execute on function private.cash_summary(uuid) to authenticated;

comment on table public.cash_sessions is
  'Caixa do dia: fundo de troco, abertura/fechamento e conferência do dinheiro. Um aberto por loja.';
comment on table public.cash_movements is
  'Sangrias e suprimentos lançados durante uma sessão de caixa.';
comment on function private.close_cash_session(uuid, numeric, text) is
  'Fecha o caixa gravando contado, esperado (só dinheiro) e a diferença.';

commit;

-- Fim do 23_caixa_e_fechamento.sql.
