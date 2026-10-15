-- =============================================================
-- QR Mesa Cardapio - 15_plano_checkout.sql
-- Execute no Supabase Dashboard > SQL Editor > New query > Run
-- Migracao IDEMPOTENTE: Fase 4 do plano de producao (fecha o T7 do roadmap) -
-- cobranca REAL da assinatura dos planos via Mercado Pago Checkout Pro
-- (API de preapproval = recorrencia mensal).
--
--   1. public.subscription_payments   - auditoria de cada cobranca de assinatura
--   2. private.platform_secrets       - token do MP DA PLATAFORMA (nao por loja)
--   3. private.register_plan_payment  - RPC unica que muda restaurants.status/plan
--   4. realtime de subscription_payments (best-effort)
--
-- Por que uma tabela propria e nao reutilizar payment_transactions:
--   payment_transactions e POR CONTA DE MESA (restaurant_id + bill_id + table_id,
--   FK restrita). A assinatura e da PLATAFORMA cobrando o restaurante - nao tem
--   bill nem mesa, e o token do Mercado Pago tambem e outro (o da plataforma,
--   guardado em private.platform_secrets; private.payment_secrets continua sendo
--   a por loja, usada pelo S10 no caixa/PWA).
--
-- Pode rodar mais de uma vez sem erro.
-- Dependencia: 01_schema.sql (restaurants, private.is_owner). Pos 14.
--
-- DEPOIS DE RODAR (passos manuais, nenhum SQL faz isso):
--   1. Preencher o token da plataforma (sem grant para o front, so service_role):
--      insert into private.platform_secrets (id, mp_access_token, mp_webhook_secret)
--      values (true, 'APP_USR-...', 'secreta-do-webhook')
--      on conflict (id) do update set mp_access_token = excluded.mp_access_token,
--                                      mp_webhook_secret = excluded.mp_webhook_secret;
--   2. Deploy das funcoes (o repo nao tem supabase/config.toml):
--        supabase functions deploy plans-checkout        (MANTER verify-jwt: so o painel chama)
--        supabase functions deploy plans-webhook --no-verify-jwt  (o MP chama sem JWT)
--   3. Registrar o webhook no painel do Mercado Pago:
--        https://<ref>.supabase.co/functions/v1/plans-webhook
--   4. No painel do MP, cadastrar https://<dominio> como dominio autorizado
--      do retorno (back_url do checkout).
-- =============================================================

-- ------------------------------------------------------------
-- 1. HISTORICO DE COBRANCAS DA ASSINATURA
--    Uma linha por evento de preapproval/pagamento do MP. Sem DELETE
--    (mesmo molde de orders/bills: o passado financeiro nunca some).
--    mp_preapproval_id = assinatura recorrente; mp_payment_id = cobranca avulsa
--    da recorrencia (cada ciclo gera um pagamento no MP).
-- ------------------------------------------------------------
create table if not exists public.subscription_payments (
  id               uuid primary key default gen_random_uuid(),
  restaurant_id    uuid not null references public.restaurants (id) on delete cascade,
  plan             text not null check (plan in ('basico', 'profissional')),
  amount           numeric(10, 2) not null check (amount >= 0),
  status           text not null default 'pending',
  mp_preapproval_id text unique,
  mp_payment_id     text unique,
  period_end       timestamptz,
  created_at       timestamptz not null default now()
);

create index if not exists idx_subscription_payments_restaurant
  on public.subscription_payments (restaurant_id, created_at desc);

alter table public.subscription_payments enable row level security;

-- Leitura: so o dono do proprio restaurante (_Manager nao e afetado: ele
-- cuida das lojas, nao da propria assinatura_). Escrita: nenhum policy =
-- so service_role (webhook e checkout passam por ele).
drop policy if exists subscription_payments_owner on public.subscription_payments;
create policy subscription_payments_owner on public.subscription_payments
  for select to authenticated
  using (private.is_owner(restaurant_id));

revoke all on public.subscription_payments from public, anon;
revoke insert, update, delete on public.subscription_payments from authenticated;
grant select on public.subscription_payments to authenticated;

-- ------------------------------------------------------------
-- 2. SEGREDO DA PLATAFORMA (mesmo modelo de private.payment_secrets da 14)
--    Tabela de 1 linha: id booleano com check (id) impede a segunda linha.
--    RLS ligada + sem policy + sem grant para anon/authenticated = ilegivel
--    pela API; so service_role (edge functions) lê.
-- ------------------------------------------------------------
create table if not exists private.platform_secrets (
  id               boolean primary key default true check (id),
  mp_access_token  text,
  mp_webhook_secret text,
  updated_at       timestamptz not null default now()
);

insert into private.platform_secrets (id) values (true) on conflict (id) do nothing;

alter table private.platform_secrets enable row level security;
revoke all on private.platform_secrets from public, anon, authenticated;
grant select, insert, update on private.platform_secrets to service_role;

-- ------------------------------------------------------------
-- 3. RPC UNICA DE EFEITO
--    Segue o molde de private.register_payment (14:831): security definer,
--    set search_path, retorno jsonb {ok, error}. Quem chama e o service_role
--    (checkout cria a linha pending; webhook atualiza e ativa/suspende).
--
--    Mapeamento de status do MP para o nosso status:
--      authorized | approved  -> restaurants.status = 'ativo'  (+ plan/mensalidade)
--      cancelled  | paused    -> 'inadimplente' SOMENTE se ja estava 'ativo'
--                                (quem cancelou um checkout pendente nunca
--                                 assinou; o trial do lado nao pode ser punido)
--      pending                -> nada muda no restaurante (aguardando pagamento)
--
--    Idempotencia: evento repetido do webhook atualiza a mesma linha
--    (unic em mp_preapproval_id / mp_payment_id) e reaplica o mesmo status.
-- ------------------------------------------------------------
create or replace function private.register_plan_payment(
  p_restaurant_id uuid,
  p_plan text,
  p_amount numeric,
  p_status text,
  p_preapproval_id text default null,
  p_payment_id text default null,
  p_period_end timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rest public.restaurants%rowtype;
  v_txid uuid;
begin
  select * into v_rest from public.restaurants where id = p_restaurant_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'restaurant_not_found');
  end if;

  -- Historico: upsert na linha da assinatura (ou do pagamento do ciclo).
  if p_preapproval_id is not null then
    update public.subscription_payments
       set status = p_status,
           period_end = coalesce(p_period_end, period_end)
     where mp_preapproval_id = p_preapproval_id
    returning id into v_txid;

    if v_txid is null then
      insert into public.subscription_payments
        (restaurant_id, plan, amount, status, mp_preapproval_id, mp_payment_id, period_end)
      values
        (p_restaurant_id, p_plan, p_amount, p_status, p_preapproval_id, p_payment_id, p_period_end)
      returning id into v_txid;
    end if;
  else
    insert into public.subscription_payments
      (restaurant_id, plan, amount, status, mp_payment_id, period_end)
    values
      (p_restaurant_id, p_plan, p_amount, p_status, p_payment_id, p_period_end)
    on conflict (mp_payment_id) do update
      set status = excluded.status,
          period_end = coalesce(excluded.period_end, public.subscription_payments.period_end)
    returning id into v_txid;
  end if;

  -- Efeito na assinatura do restaurante (fonte do SubscriptionGate).
  if p_status in ('authorized', 'approved') then
    update public.restaurants
       set status = 'ativo',
           plan = case when p_plan in ('basico', 'profissional') then p_plan else plan end,
           monthly_price = case
             when p_plan = 'profissional' then 89.90
             when p_plan = 'basico'       then 49.90
             else monthly_price
           end
     where id = p_restaurant_id;
  elsif p_status in ('cancelled', 'paused', 'rejected', 'expired')
        and v_rest.status = 'ativo' then
    update public.restaurants
       set status = 'inadimplente'
     where id = p_restaurant_id;
  end if;

  return jsonb_build_object('ok', true, 'transactionId', v_txid, 'status', p_status);
end $$;

revoke all on function private.register_plan_payment(uuid, text, numeric, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function private.register_plan_payment(uuid, text, numeric, text, text, text, timestamptz)
  to service_role;

-- ------------------------------------------------------------
-- 4. REALTIME (best-effort, mesmo molde da parte 8 da 14)
--    Sem a publicacao supabase_realtime o painel nao recebe o status da
--    assinatura ao vivo - ele relembra no proximo carregamento.
-- ------------------------------------------------------------
do $$
begin
  begin
    execute 'alter publication supabase_realtime add table public.subscription_payments';
  exception
    when undefined_object then
      raise notice 'publicacao supabase_realtime ausente - subscription_payments fora do realtime';
    when duplicate_object then
      null;
  end;
end $$;

-- Fim do 15_plano_checkout.sql.
