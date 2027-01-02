-- ============================================================
-- QR Mesa Cardápio - 48_maquininha_cartao.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE - Integração de maquininha (cartão):
--   1. `restaurant_payment_configs`: provedor de maquininha + terminal
--      (MP Point) / serial(ns) de device (Pagar.me Connect).
--   2. `payment_transactions.integration` passa a aceitar os provedores de
--      maquininha (`mercadopago_point`, `pagarme_connect`) - a baixa continua
--      pendente → aprovada pelo webhook/polling, igual ao Pix dinâmico.
--   3. `private.card_secrets`: segredo do Pagar.me por restaurante (SÓ
--      service_role lê - mesmo molde de private.payment_secrets, D8).
--   4. `card_charges`: rastreio da cobrança na maquininha (pedido → transação).
--      RLS ligada SEM policy = deny por padrão; só a edge function
--      (service_role) lê/escreve.
--
--   O fluxo de aprovação NÃO cria RPC nova: compõe as existentes
--   (private.create_order + private.close_bill pendente + private.settle_bill
--   + private.cancel_table), orquestradas pela edge function `card-charge`.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. Config da maquininha por restaurante
-- ------------------------------------------------------------
alter table public.restaurant_payment_configs
  add column if not exists card_provider text
    check (card_provider is null or card_provider in ('mercadopago_point', 'pagarme_connect'));

comment on column public.restaurant_payment_configs.card_provider is
  'Provedor da maquininha (null = baixa manual de cartão, como hoje).';

alter table public.restaurant_payment_configs
  add column if not exists card_terminal_id text;

comment on column public.restaurant_payment_configs.card_terminal_id is
  'Terminal Mercado Pago Point (ex.: NEWLAND_N950__SBX0000001).';

alter table public.restaurant_payment_configs
  add column if not exists card_device_serials text[] not null default '{}';

comment on column public.restaurant_payment_configs.card_device_serials is
  'Serial(ns) do(s) device(s) Pagar.me Connect (Stone/Ton).';

-- ------------------------------------------------------------
-- 2. Integrações de maquininha no check de payment_transactions
--    (o check inline da 14 vira constraint nomeada; recria com os novos
--    valores - linhas existentes continuam válidas)
-- ------------------------------------------------------------
alter table public.payment_transactions
  drop constraint if exists payment_transactions_integration_check;

alter table public.payment_transactions
  add constraint payment_transactions_integration_check
  check (integration in (
    'manual', 'static_pix', 'mercadopago', 'itau_oauth', 'inter_oauth',
    'mercadopago_point', 'pagarme_connect'
  ));

-- ------------------------------------------------------------
-- 3. Segredo do Pagar.me (SÓ service_role - D8)
-- ------------------------------------------------------------
create table if not exists private.card_secrets (
  restaurant_id       uuid primary key references public.restaurants (id) on delete cascade,
  pagarme_secret_key  text,
  updated_at          timestamptz not null default now()
);

comment on table private.card_secrets is
  'Segredos de maquininha por restaurante (Pagar.me SK). Só service_role lê.';

alter table private.card_secrets enable row level security;

revoke all on private.card_secrets from public, anon, authenticated;
grant select, insert, update on private.card_secrets to service_role;

-- ------------------------------------------------------------
-- 4. Rastreio da cobrança na maquininha
--    status espelha o estado do provedor: created → at_terminal →
--    processed | failed | canceled | expired.
--    mode: 'table' (conta de mesa) | 'counter' (venda de balcão - em caso
--    terminal a edge function libera a mesa técnica via cancel_table).
-- ------------------------------------------------------------
create table if not exists public.card_charges (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  bill_id       uuid references public.bills (id) on delete set null,
  provider      text not null check (provider in ('mercadopago_point', 'pagarme_connect')),
  order_id      text not null,
  payment_id    text,
  terminal      text,
  mode          text not null default 'table' check (mode in ('table', 'counter')),
  amount        numeric(10, 2) not null check (amount > 0),
  method        text not null check (method in ('credit_card', 'debit_card', 'meal_voucher')),
  status        text not null default 'created'
    check (status in ('created', 'at_terminal', 'processed', 'failed', 'canceled', 'expired')),
  expires_at    timestamptz,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create unique index if not exists uq_card_charge_order
  on public.card_charges (restaurant_id, provider, order_id);
create index if not exists idx_card_charges_restaurant_status
  on public.card_charges (restaurant_id, status);
create index if not exists idx_card_charges_bill
  on public.card_charges (bill_id);

alter table public.card_charges enable row level security;

-- Sem policy para anon/authenticated = deny por padrão: a UI lê o estado só
-- pela edge function `card-charge` (que valida papel staff dentro dela).
revoke all on public.card_charges from public, anon, authenticated;

-- ------------------------------------------------------------
-- 5. Liberação do balcão quando a cobrança terminal falha
--    Chamada SOMENTE pela edge function (service_role): o webhook/polling
--    não têm JWT de usuário, e private.cancel_table exige papel membro.
--    Mesma régua do cancel_table (39) para a mesa técnica: cancela pedidos
--    abertos + contas abertas da mesa de balcão, para o próximo counter_sale
--    não esbarrar em counter_busy.
-- ------------------------------------------------------------
create or replace function private.card_charge_release(p_charge_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_charge public.card_charges%rowtype;
  v_table  uuid;
  v_orders uuid[];
  v_bills  uuid[];
begin
  select * into v_charge from public.card_charges where id = p_charge_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  -- Só a venda de balcão precisa de liberação; conta de mesa fica aberta
  -- (o caixa decide reenviar à maquininha ou outro método).
  if v_charge.mode <> 'counter' then
    return jsonb_build_object('ok', true, 'released', false);
  end if;

  select id into v_table
    from public.restaurant_tables
   where restaurant_id = v_charge.restaurant_id
     and is_counter
     and active
   limit 1;
  if v_table is null then
    return jsonb_build_object('ok', true, 'released', false);
  end if;

  select coalesce(array_agg(id), array[]::uuid[]) into v_orders
    from public.orders
   where table_id = v_table
     and status in ('received', 'preparing', 'ready');

  select coalesce(array_agg(id), array[]::uuid[]) into v_bills
    from public.bills
   where table_id = v_table
     and status = 'aberta';

  if array_length(v_orders, 1) is not null then
    update public.orders set status = 'cancelled' where id = any (v_orders);
  end if;
  if array_length(v_bills, 1) is not null then
    update public.bills set status = 'cancelled' where id = any (v_bills);
    delete from public.bill_orders where bill_id = any (v_bills);
    update public.payment_transactions
       set status = 'cancelled'
     where bill_id = any (v_bills)
       and status in ('pending', 'processing');
  end if;

  return jsonb_build_object('ok', true, 'released', true);
end;
$$;

revoke all on function private.card_charge_release(uuid) from public, anon, authenticated;
grant execute on function private.card_charge_release(uuid) to service_role;

commit;

-- Fim do 48_maquininha_cartao.sql.
