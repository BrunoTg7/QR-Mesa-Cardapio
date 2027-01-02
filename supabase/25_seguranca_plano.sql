-- supabase/25_seguranca_plano.sql
-- ============================================================
-- Fase 0 - item 1 aprovado pelo dono (2026-12-05): SÓ SEGURANÇA.
-- Nada muda no contrato com o front - tudo que a interface já bloqueia
-- passa a ser travado também no servidor (regra 6 do plano de produção:
-- preço, total, taxa, permissão e limite validados NO SERVIDOR):
--
--   1. trigger em `restaurants`: status/plan/monthly_price/trial_ends_at
--      só mudam fora de uma sessão `authenticated` (webhook/plans-verify =
--      service_role; SuperAdmin = super admin) - fecha o autosserviço de
--      assinatura (FASE0.md §2.2.3);
--   2. papel em `private.cancel_open_bill`: dono/gerente/caixa - fecha o
--      §2.2.1 (antes qualquer membro, inclusive cozinha, cancelava conta
--      aberta sabendo o id da mesa);
--   3. limite de 15 mesas ATIVAS do plano Básico no servidor - fecha o
--      §2.2.2 (antes era só front: UI + syncTables rodam no navegador).
--
-- Compatível com o front atual (migração antes do front): ele nunca tenta
-- nada que aqui é travado - o guard de mesas do `syncTables` já barra a
-- 16ª na interface com o MESMO texto, e o Settings só muda nome/tema.
--
-- Reversão:
--   drop trigger if exists trg_guard_restaurant_billing on public.restaurants;
--   drop trigger if exists trg_table_limit on public.restaurant_tables;
--   drop function if exists private.guard_restaurant_billing();
--   drop function if exists private.enforce_table_limit();
--   e restaurar o corpo antigo de private.cancel_open_bill
--   (git show <commit>:supabase/14_pagamentos_checkout.sql).
-- ============================================================

-- ------------------------------------------------------------
-- 1. COLUNAS DE ASSINATURA SÃO DA PLATAFORMA
--    `current_user` distingue quem mexe:
--      'authenticated'  → sessão de usuário (dono/gerente via API) → trava;
--      'service_role'   → webhooks/plans-verify/edge (auth.uid() nulo) → libera;
--      'postgres'       → migração, pg_cron, RPC security definer → libera.
--    Super admin autenticado (painel /admin) passa pelo is_super_admin().
--    Colunas protegidas são checadas com `is distinct from`: update de
--    nome/tema/horário do dono segue normal.
-- ------------------------------------------------------------
create or replace function private.guard_restaurant_billing()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE'
     and (new.status         is distinct from old.status
       or new.plan           is distinct from old.plan
       or new.monthly_price  is distinct from old.monthly_price
       or new.trial_ends_at  is distinct from old.trial_ends_at)
     and current_user = 'authenticated'
     and not private.is_super_admin() then
    raise exception 'status, plano, preço e trial são gerenciados pela plataforma'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_restaurant_billing on public.restaurants;
create trigger trg_guard_restaurant_billing
  before update on public.restaurants
  for each row
  execute function private.guard_restaurant_billing();

-- ------------------------------------------------------------
-- 2. CANCEL_OPEN_BILL COM PAPEL
--    Mesma trava das demais RPCs de conta (close_bill 14:567,
--    register_payment 14:863): staff = dono/gerente/caixa. O front só
--    chama a partir do Caixa/Fechamento (papéis que já passam).
--    Mantém o contrato de retorno: ok/error em jsonb.
-- ------------------------------------------------------------
create or replace function private.cancel_open_bill(p_table_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_ids uuid[];
begin
  select restaurant_id into v_restaurant
    from public.restaurant_tables
   where id = p_table_id;

  if v_restaurant is null then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  -- Fase 0 §2.2.1: sem gate de papel aqui, o cozinha cancelava conta.
  if not private.is_member(v_restaurant, array['dono', 'gerente', 'caixa']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  select coalesce(array_agg(id), array[]::uuid[]) into v_ids
    from public.bills
   where table_id = p_table_id and status = 'aberta';

  if array_length(v_ids, 1) is null then
    return jsonb_build_object('ok', true, 'cancelled', 0);
  end if;

  update public.bills set status = 'cancelled' where id = any (v_ids);
  delete from public.bill_orders where bill_id = any (v_ids);
  return jsonb_build_object('ok', true, 'cancelled', array_length(v_ids, 1));
end;
$$;

-- ------------------------------------------------------------
-- 3. LIMITE DE MESAS NO SERVIDOR (Básico = 15 ativas)
--    Mesma regra do front (subscription.ts tableLimit / realdata
--    syncTables): só barra quem está AUMENTANDO - insert ativo ou
--    transição inativo→ativo. Quem já está acima pode editar/desativar.
--    Profissional (null no front) não trava aqui também.
--    `for update` na linha da loja serializa duas inserções simultâneas
--    que passariam ambas pela contagem (a FK só trava depois, no AFTER).
--    Texto idêntico ao tableLimitMessage(15) do front.
-- ------------------------------------------------------------
create or replace function private.enforce_table_limit()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_plan   text;
  v_limit  int := 15;
  v_active int;
begin
  -- mesa inativa não conta e update que não liga mesa não passa por aqui
  if not new.active then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.active then
    return new;
  end if;

  select plan into v_plan
    from public.restaurants
   where id = new.restaurant_id
     for update;

  if v_plan is null then
    return new; -- linha sumiu: a FK (23503) reporta depois
  end if;
  if lower(v_plan) = 'profissional' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    select count(*) into v_active
      from public.restaurant_tables
     where restaurant_id = new.restaurant_id
       and active;
  else
    select count(*) into v_active
      from public.restaurant_tables
     where restaurant_id = new.restaurant_id
       and active
       and id <> old.id;
  end if;

  if v_active >= v_limit then
    raise exception 'Seu plano permite até % mesas ativas. Desative uma mesa para ativar outra.', v_limit
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_table_limit on public.restaurant_tables;
create trigger trg_table_limit
  before insert or update on public.restaurant_tables
  for each row
  execute function private.enforce_table_limit();

-- Fim da 25_seguranca_plano.sql.
