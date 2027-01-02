-- ============================================================
-- QR Mesa Cardápio - 14_pagamentos_checkout.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE: S10 - pagamentos e checkout operacional
-- (espec: docs/superpowers/specs/2026-10-07-s10-pagamentos-checkout-design.md).
--
-- Sumário (9 blocos):
--   1. public.restaurant_payment_configs - config não-sensível da loja
--   2. public.coupons                     - cupom de desconto com código
--   3. public.bills + colunas de composição financeira (D4/D12)
--   4. public.bill_orders                 - vincula pedido ↔ conta (D5)
--   5. public.payment_transactions        - auditoria de cada recebimento
--   6. private.payment_secrets            - token de gateway (D8, sem grant)
--   7. RPCs: _bill_payload/_payment_check (internas),
--      validate_coupon, settle_bill, close_bill, register_payment,
--      cancel_open_bill (D3)
--   8. Realtime: bills + payment_transactions na publicação supabase_realtime (D14)
--   9. Leitura do cliente anônimo (D20) e grants finais
--
-- ORDEM DE PUBLICAÇÃO (D2):
--   1. Front novo publicado (banco sem esta migração → closeBill cai no
--      caminho legado pelo isMissingRpc e o caixa continua fechando conta);
--   2. Settings → API → "Exposed schemas" → schema `private`
--      (passo manual; nenhum SQL muda o Data API - mesmo aviso da 11);
--   3. Rodar ESTE arquivo (pode rodar 2x: idempotente);
--   4. Settings → API → Functions: ligar `close_bill`, `register_payment`,
--      `settle_bill`, `cancel_open_bill` e `validate_coupon` (criar a função
--      não a expõe).
--
-- Esta migração NÃO revoga o insert direto de `bills` (diferente da 11 com
-- `orders`): o front velho continua gravando conta pelo caminho antigo com o
-- banco novo - fail-open nos dois sentidos.
--
-- Depende das migrações 11 → 12 → 13 (private.is_member, private._check_pin,
-- private.create_order, private.release_table_session e pg_cron).
-- ============================================================

-- ------------------------------------------------------------
-- 1. CONFIG DE PAGAMENTOS DA LOJA (1 linha por restaurante)
--    Guarda só campo não-sensível: token de gateway é D8, em
--    private.payment_secrets. Sem DELETE (mesmo padrão de bills).
-- ------------------------------------------------------------
create table if not exists public.restaurant_payment_configs (
  restaurant_id uuid primary key references public.restaurants (id) on delete cascade,
  active_integration text not null default 'static_pix'
    check (active_integration in ('static_pix', 'mercadopago', 'itau_oauth', 'inter_oauth', 'manual')),
  static_pix_key text,
  static_pix_holder text,
  static_pix_city text,
  mp_public_key text,
  service_fee_enabled boolean not null default true,
  service_fee_percentage numeric(4, 2) not null default 10
    check (service_fee_percentage >= 0 and service_fee_percentage <= 100),
  tip_enabled boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.restaurant_payment_configs enable row level security;

-- SELECT cobre anon de propósito (D9 + D20): o PWA do cliente gera o QR Pix
-- estático no aparelho e precisa da chave/nome/cidade - nada aqui é segredo
-- (D8 deixou os tokens em private.payment_secrets). O `exists` de mesa ativa é
-- o mesmo molde das policies de orders (01:488-499); qualquer visitante do
-- cardápio de uma casa com mesa aberta já enxerga cardápio e comanda.
drop policy if exists payment_configs_select on public.restaurant_payment_configs;
create policy payment_configs_select on public.restaurant_payment_configs
  for select to anon, authenticated
  using (
    private.is_member(restaurant_id)
    or exists (
      select 1 from public.restaurant_tables t
      where t.restaurant_id = restaurant_payment_configs.restaurant_id
        and t.active = true
    )
  );

drop policy if exists payment_configs_insert on public.restaurant_payment_configs;
create policy payment_configs_insert on public.restaurant_payment_configs
  for insert to authenticated
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

drop policy if exists payment_configs_update on public.restaurant_payment_configs;
create policy payment_configs_update on public.restaurant_payment_configs
  for update to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente']))
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

-- As privileges default do Supabase liberam tudo em tabela nova: rebaixa para
-- o que as policies acima permitem de fato.
revoke all on public.restaurant_payment_configs from anon, authenticated;
grant select, insert, update on public.restaurant_payment_configs to authenticated;
grant select on public.restaurant_payment_configs to anon;

-- ------------------------------------------------------------
-- 2. CUPONS
--    select = membro (não público: só caixa/PWA validam via RPC);
--    escrita = dono/gerente (D7). Sem delete - `is_active` desliga.
-- ------------------------------------------------------------
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  code text not null,
  discount_type text not null check (discount_type in ('percentage', 'fixed')),
  discount_value numeric(10, 2) not null check (discount_value > 0),
  min_order_value numeric(10, 2) not null default 0,
  max_discount_amount numeric(10, 2),
  valid_from timestamptz not null default now(),
  valid_until timestamptz not null,
  usage_limit int,
  times_used int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, code)
);

alter table public.coupons enable row level security;

drop policy if exists coupons_select on public.coupons;
create policy coupons_select on public.coupons
  for select to authenticated
  using (private.is_member(restaurant_id));

drop policy if exists coupons_insert on public.coupons;
create policy coupons_insert on public.coupons
  for insert to authenticated
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

drop policy if exists coupons_update on public.coupons;
create policy coupons_update on public.coupons
  for update to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente']))
  with check (private.is_member(restaurant_id, array['dono', 'gerente']));

revoke all on public.coupons from anon, authenticated;
grant select, insert, update on public.coupons to authenticated;

-- ------------------------------------------------------------
-- 3. BILLS - colunas de composição financeira
--    Linhas legadas nascem 'quitadas' (default): fecho antigo = registro
--    histórico. 'cancelled' existe para o caso "Liberar mesa sem faturar"
--    (a spec trata como cancelled; sem ele a bill abandonada travaria os
--    pedidos - bill_orders é limpo junto, no caminho de cancelamento).
--    `total` deixa de ser aceito do front daqui em diante (D4): só a RPC
--    escreve a conta nova, recalculando no servidor.
-- ------------------------------------------------------------
alter table public.bills
  add column if not exists status text not null default 'quitada'
    check (status in ('aberta', 'quitada', 'cancelled')),
  add column if not exists subtotal numeric(10, 2) not null default 0
    check (subtotal >= 0),
  add column if not exists service_fee numeric(10, 2) not null default 0
    check (service_fee >= 0),
  add column if not exists discount_amount numeric(10, 2) not null default 0
    check (discount_amount >= 0),
  add column if not exists tip_amount numeric(10, 2) not null default 0
    check (tip_amount >= 0),
  add column if not exists paid_amount numeric(10, 2) not null default 0
    check (paid_amount >= 0);

-- coupon_id vem depois: FK exige a tabela de coupons (bloco 2) já criada.
alter table public.bills
  add column if not exists coupon_id uuid references public.coupons (id) on delete set null;

create index if not exists idx_bills_table_status on public.bills (table_id, status);

-- ------------------------------------------------------------
-- 4. BILL_ORDERS - quais pedidos compõem cada conta (D5)
--    unique(order_id) = um pedido só pode estar numa conta: fecha o risco de
--    cobrança duplicada quando dois caixas fecham a mesma mesa em paralelo
--    (junto com o advisory lock das RPCs).
-- ------------------------------------------------------------
create table if not exists public.bill_orders (
  bill_id uuid not null references public.bills (id) on delete cascade,
  order_id uuid not null unique references public.orders (id) on delete restrict,
  primary key (bill_id, order_id)
);

alter table public.bill_orders enable row level security;

drop policy if exists bill_orders_select on public.bill_orders;
create policy bill_orders_select on public.bill_orders
  for select to authenticated
  using (exists (
    select 1 from public.bills b
    where b.id = bill_orders.bill_id
      and private.is_member(b.restaurant_id)
  ));

-- Escrita só pela RPC (definer): nenhum grant de insert/update para o cliente.
revoke all on public.bill_orders from anon, authenticated;
grant select on public.bill_orders to authenticated;

-- ------------------------------------------------------------
-- 5. PAYMENT_TRANSACTIONS - trilha de auditoria de cada recebimento
--    Sem grant de insert direto: criação só via RPC (mesmo molde da 11,
--    que revogou o insert de orders em 11:175-176).
-- ------------------------------------------------------------
create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  bill_id uuid not null references public.bills (id) on delete cascade,
  table_id uuid not null references public.restaurant_tables (id) on delete restrict,
  scope text not null default 'mesa' check (scope in ('mesa', 'pessoa')),
  customer_name text,
  method text not null
    check (method in ('pix', 'credit_card', 'debit_card', 'cash', 'meal_voucher')),
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'approved', 'rejected', 'refunded', 'cancelled')),
  integration text not null default 'manual'
    check (integration in ('manual', 'static_pix', 'mercadopago', 'itau_oauth', 'inter_oauth')),
  amount numeric(10, 2) not null check (amount > 0),
  received_amount numeric(10, 2),
  change_amount numeric(10, 2),
  external_id text,
  qr_payload text,
  qr_image text,
  paid_at timestamptz,
  idempotency_key text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_payment_external
  on public.payment_transactions (restaurant_id, external_id)
  where external_id is not null;
create unique index if not exists uq_payment_idem
  on public.payment_transactions (restaurant_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists idx_payment_bill on public.payment_transactions (bill_id);
create index if not exists idx_payment_restaurant_created
  on public.payment_transactions (restaurant_id, created_at desc);

alter table public.payment_transactions enable row level security;

drop policy if exists payment_transactions_select on public.payment_transactions;
create policy payment_transactions_select on public.payment_transactions
  for select to authenticated
  using (private.is_member(restaurant_id));

revoke all on public.payment_transactions from anon, authenticated;
grant select on public.payment_transactions to authenticated;

-- ------------------------------------------------------------
-- 6. SEGREDO DOS GATEWAYS (D8)
--    Token do Mercado Pago e client_secret de banco NUNCA podem ser lidos
--    pelo bundle do front: schema private, sem policy (RLS ligada = ninguém
--    via API) e sem grant para anon/authenticated. Só service_role (edge
--    functions da Fase 3) lê.
--    Colunas oauth_* guardam o callback da Fase 3 (D19) - o front nunca
--    vê nem `providerAccountId` nem `tokenExpiresAt`.
-- ------------------------------------------------------------
create table if not exists private.payment_secrets (
  restaurant_id uuid primary key references public.restaurants (id) on delete cascade,
  mp_access_token text,
  mp_webhook_secret text,
  itau_client_id text,
  itau_client_secret text,
  itau_account_id text,
  itau_token_expires_at timestamptz,
  inter_client_id text,
  inter_client_secret text,
  inter_account_id text,
  inter_token_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table private.payment_secrets enable row level security;
revoke all on private.payment_secrets from public, anon, authenticated;
grant select, insert, update on private.payment_secrets to service_role;

-- ------------------------------------------------------------
-- 7. RPCs
--     Todas security definer + set search_path = public, pg_temp e retorno
--     jsonb {ok, error, ...} - mesmo molde de 12_sessao_ociosa.sql:194-219.
-- ------------------------------------------------------------

-- 7.1 Resposta padrão de conta (interna, sem grant): a composição gravada é
--     SEMPRE devolvida ao front - a conta recalculada no servidor é a fonte
--     da verdade (D4) e a UI corrige o rascunho local com ela.
-- Volatile de propósito: ela lê linhas que a própria transação acabou de
-- gravar (bill/recebimento), e uma STABLE reutilizaria o snapshot antigo.
create or replace function private._bill_payload(p_bill_id uuid)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'ok', true,
    'bill_id', b.id,
    'status', b.status,
    'scope', b.scope,
    'customer_name', b.customer_name,
    'subtotal', b.subtotal,
    'service_fee', b.service_fee,
    'discount', b.discount_amount,
    'tip', b.tip_amount,
    'total', b.total,
    'paid_amount', b.paid_amount,
    'change', coalesce((
      select sum(pt.change_amount)
        from public.payment_transactions pt
       where pt.bill_id = b.id and pt.status = 'approved'
    ), 0)
  )
  from public.bills b
  where b.id = p_bill_id;
$$;

-- 7.2 Método/integração (interna, sem grant): valida a forma de pagamento e
--     resolve qual integrador processa o Pix. Cartão/dinheiro/voucher são
--     baixa manual (D18) - integration sempre 'manual'. Pix estático sem
--     chave configurada = integration_not_configured.
create or replace function private._payment_check(
  p_restaurant_id uuid,
  p_method text,
  p_integration text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_method text := nullif(trim(coalesce(p_method, '')), '');
  v_integration text := nullif(trim(coalesce(p_integration, '')), '');
  v_cfg_integration text;
  v_pix_key text;
begin
  if v_method is null
     or v_method not in ('pix', 'credit_card', 'debit_card', 'cash', 'meal_voucher') then
    return jsonb_build_object('ok', false, 'error', 'invalid_method');
  end if;

  if v_method <> 'pix' then
    return jsonb_build_object('ok', true, 'method', v_method, 'integration', 'manual');
  end if;

  select coalesce(active_integration, 'static_pix'), static_pix_key
    into v_cfg_integration, v_pix_key
    from public.restaurant_payment_configs
   where restaurant_id = p_restaurant_id;

  -- Sem linha de config = default das colunas (Pix estático).
  v_integration := coalesce(v_integration, coalesce(v_cfg_integration, 'static_pix'));

  -- 'manual' (sem gateway) ou valor estranho → Pix indisponível.
  if v_integration not in ('static_pix', 'mercadopago', 'itau_oauth', 'inter_oauth') then
    return jsonb_build_object('ok', false, 'error', 'integration_not_configured');
  end if;
  if v_integration = 'static_pix'
     and nullif(trim(coalesce(v_pix_key, '')), '') is null then
    return jsonb_build_object('ok', false, 'error', 'integration_not_configured');
  end if;

  return jsonb_build_object('ok', true, 'method', v_method, 'integration', v_integration);
end;
$$;

-- 7.3 Validar cupom (prévia do Caixa). Só dono/gerente (D7): sem o gate,
--     qualquer autenticado consultaria cupons de qualquer restaurante.
--     Não incrementa times_used - quem conta é o close_bill.
create or replace function private.validate_coupon(
  p_restaurant_id uuid,
  p_code text,
  p_subtotal numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c public.coupons%rowtype;
  v_code text := nullif(trim(coalesce(p_code, '')), '');
begin
  if not private.is_member(p_restaurant_id, array['dono', 'gerente']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_code is null then
    return jsonb_build_object('ok', false, 'error', 'coupon_invalid');
  end if;

  select * into c
    from public.coupons
   where restaurant_id = p_restaurant_id
     and upper(code) = upper(v_code);
  if not found or c.is_active is not true then
    return jsonb_build_object('ok', false, 'error', 'coupon_invalid');
  end if;
  if now() < c.valid_from or now() > c.valid_until then
    return jsonb_build_object('ok', false, 'error', 'coupon_expired');
  end if;
  if c.usage_limit is not null and c.times_used >= c.usage_limit then
    return jsonb_build_object('ok', false, 'error', 'coupon_limit');
  end if;
  if coalesce(p_subtotal, 0) > 0 and p_subtotal < c.min_order_value then
    return jsonb_build_object(
      'ok', false, 'error', 'coupon_invalid',
      'min_order_value', c.min_order_value
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'id', c.id,
    'discount_type', c.discount_type,
    'discount_value', c.discount_value,
    'max_discount_amount', c.max_discount_amount,
    'min_order_value', c.min_order_value
  );
end;
$$;

-- 7.4 Quitar conta (idempotente). Chamada pelas close_bill/register_payment e
--     pelo webhook da Fase 3 (service_role). Grant NÃO vai para anon:
--     cliente nenhum pode se auto-quitar sem passar pelo close_bill (que
--     força status 'pending' para quem não é equipe).
--     `auth.uid()` nulo = chamada interna de RPC com caller anônimo ou o
--     service_role do webhook; só cobramos papel quando há sessão.
create or replace function private.settle_bill(p_bill_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_bill public.bills%rowtype;
  v_paid numeric;
  v_open_bills int;
  v_open_orders int;
begin
  select * into v_bill from public.bills where id = p_bill_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'bill_not_found');
  end if;

  if auth.uid() is not null
     and not private.is_member(v_bill.restaurant_id, array['dono', 'gerente', 'caixa']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if v_bill.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'bill_cancelled');
  end if;
  if v_bill.status = 'quitada' then
    return private._bill_payload(p_bill_id);      -- já quitada: no-op (D3)
  end if;

  -- paid_amount é mantido só aqui: fonte única = soma das aprovadas.
  select coalesce(sum(amount), 0) into v_paid
    from public.payment_transactions
   where bill_id = p_bill_id and status = 'approved';
  update public.bills set paid_amount = v_paid where id = p_bill_id;

  if v_paid < v_bill.total then
    return private._bill_payload(p_bill_id);      -- saldo em aberto: bill segue 'aberta'
  end if;

  update public.bills set status = 'quitada' where id = p_bill_id;

  update public.orders o
     set status = 'paid', paid_at = now()
    from public.bill_orders bo
   where bo.bill_id = p_bill_id
     and o.id = bo.order_id
     and o.status in ('received', 'preparing', 'ready');

  -- D6: mesa só libera quando não restam bills abertas nem pedidos abertos.
  -- O release é inlined (em vez de private.release_table_session) porque essa
  -- checagem exige membership e derrubaria a transação do cliente anônimo que
  -- acabou de quitar pelo Pix.
  select count(*) into v_open_bills
    from public.bills
   where table_id = v_bill.table_id and status = 'aberta';
  select count(*) into v_open_orders
    from public.orders
   where table_id = v_bill.table_id
     and status in ('received', 'preparing', 'ready');

  if v_open_bills = 0 and v_open_orders = 0 then
    update public.restaurant_tables
       set session_active = false, session_opened_by = '', session_opened_at = null,
           session_expires_at = null, session_close_reason = 'manual'
     where id = v_bill.table_id;
    delete from public.table_pins where table_id = v_bill.table_id;
  end if;

  return private._bill_payload(p_bill_id);
end;
$$;

-- 7.5 Fechar conta: cria a conta (ou reusa a aberta do mesmo escopo),
--     vincula os pedidos, recalcula o total NO SERVIDOR (D4) e registra o
--     1º recebimento; se quitar, chama settle_bill.
--     Parâmetros do spec + 2 extras documentados:
--       p_amount  = 1ª parcela do rateio (null = total da conta);
--       p_status/p_integration = fluxo Pix pendente (Fase 3/4, flow B).
--     Concorrência: advisory lock na mesa antes de ler o que será cobrado
--     (dois caixas fechando a mesma mesa em paralelo).
create or replace function private.close_bill(
  p_table_id uuid,
  p_scope text default 'mesa',
  p_person text default null,
  p_service_fee boolean default true,
  p_discount numeric default 0,
  p_tip numeric default 0,
  p_coupon_code text default null,
  p_method text default 'cash',
  p_amount numeric default null,
  p_received numeric default null,
  p_idem text default null,
  p_status text default 'approved',
  p_integration text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_active boolean;
  v_staff boolean;
  v_mgr boolean;
  v_scope text := coalesce(p_scope, 'mesa');
  v_person text := nullif(trim(coalesce(p_person, '')), '');
  v_service_fee boolean := coalesce(p_service_fee, true);
  v_manual_discount numeric := greatest(coalesce(p_discount, 0), 0);
  v_tip numeric := greatest(coalesce(p_tip, 0), 0);
  v_coupon_code text := nullif(trim(coalesce(p_coupon_code, '')), '');
  v_status text := coalesce(p_status, 'approved');
  v_idem text := nullif(trim(coalesce(p_idem, '')), '');
  v_fee_on boolean := true;
  v_fee_pct numeric := 10;
  v_check jsonb;
  v_method text;
  v_integration text;
  v_bill_id uuid;
  v_existing public.bills%rowtype;
  v_new_orders uuid[];
  v_subtotal numeric := 0;
  v_fee numeric := 0;
  v_coupon_id uuid;
  v_coupon_discount numeric := 0;
  v_discount_total numeric := 0;
  v_total numeric := 0;
  v_paid numeric := 0;
  v_amount numeric;
  v_received numeric;
  v_change numeric := null;
begin
  if v_scope not in ('mesa', 'pessoa') then
    return jsonb_build_object('ok', false, 'error', 'invalid_scope');
  end if;

  -- 1. Mesa = origem do restaurant_id (nunca vem do caller).
  select restaurant_id, active into v_restaurant, v_active
    from public.restaurant_tables where id = p_table_id;
  if not found or v_active is not true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  -- 2. Papéis (D7): equipe de caixa opera; cozinha não entra; quem não é
  --    membro é cliente do QR e recebe o recorte de cliente abaixo.
  v_staff := private.is_member(v_restaurant, array['dono', 'gerente', 'caixa']);
  v_mgr := private.is_member(v_restaurant, array['dono', 'gerente']);
  if private.is_member(v_restaurant) and not v_staff then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if not v_staff then
    -- Cliente: só abre conta com recebimento PENDENTE (baixa é do caixa ou do
    -- webhook), sem desconto/cupom e sem troco. A taxa ele não decide:
    -- v_service_fee só é lido no ramo de equipe, então quem não é equipe
    -- segue a config da loja (não dá pra burlar a taxa chamando a RPC).
    v_status := 'pending';
    v_manual_discount := 0;
    v_coupon_code := null;
  else
    -- Desconto manual e cupom são de dono/gerente (D7); caixa não negocia.
    if v_manual_discount > 0 and not v_mgr then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    if v_coupon_code is not null and not v_mgr then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
  end if;

  if v_status not in ('approved', 'pending') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;

  -- 3. Config da loja (sem linha = defaults das colunas: taxa 10% ligada).
  select coalesce(service_fee_enabled, true), coalesce(service_fee_percentage, 10)
    into v_fee_on, v_fee_pct
    from public.restaurant_payment_configs
   where restaurant_id = v_restaurant;
  if not found then
    v_fee_on := true;
    v_fee_pct := 10;
  end if;

  -- 4. Método/integração (Pix sem chave = recusa aqui, não na UI).
  v_check := private._payment_check(v_restaurant, p_method, p_integration);
  if coalesce(v_check ->> 'ok', 'false') <> 'true' then
    return v_check;
  end if;
  v_method := v_check ->> 'method';
  v_integration := v_check ->> 'integration';

  -- 5. Dois caixas na mesma mesa: um espera o outro antes de ler estado.
  perform pg_advisory_xact_lock(hashtext(p_table_id::text));

  -- 6. Replay idempotente (p_idem): devolve a conta original.
  if v_idem is not null then
    select bill_id into v_bill_id
      from public.payment_transactions
     where restaurant_id = v_restaurant and idempotency_key = v_idem
     limit 1;
    if v_bill_id is not null then
      return private._bill_payload(v_bill_id);
    end if;
  end if;

  -- 7. Já existe conta ABERTA para este escopo? (D12: a composição - taxa,
  --    desconto, cupom, gorjeta - congela na abertura; quem paga depois não
  --    renegocia). Reuso também absorve pedidos que entraram depois.
  if v_scope = 'pessoa' and v_person is null then
    return jsonb_build_object('ok', false, 'error', 'person_required');
  end if;

  if v_scope = 'mesa' then
    select * into v_existing
      from public.bills
     where table_id = p_table_id and scope = 'mesa' and status = 'aberta'
     order by created_at desc
     limit 1;
  else
    select * into v_existing
      from public.bills
     where table_id = p_table_id and scope = 'pessoa'
       and customer_name = v_person and status = 'aberta'
     order by created_at desc
     limit 1;
  end if;

  -- 8. Pedidos em aberto da mesa/ pessoa que ainda não estão em conta nenhuma
  --    (os de uma conta pendente ficam de lá - evita cobrar duas vezes).
  select coalesce(array_agg(o.id), array[]::uuid[]) into v_new_orders
    from public.orders o
   where o.table_id = p_table_id
     and o.status in ('received', 'preparing', 'ready')
     and not exists (
       select 1 from public.bill_orders bo where bo.order_id = o.id
     )
     and (v_scope = 'mesa' or o.customer_name = v_person);

  if v_existing.id is null then
    -- 8a. Nada em aberto para faturar?
    if coalesce(array_length(v_new_orders, 1), 0) = 0 then
      if exists (
        select 1
          from public.bill_orders bo
          join public.orders o on o.id = bo.order_id
         where o.table_id = p_table_id
           and (v_scope = 'mesa' or o.customer_name = v_person)
      ) then
        return jsonb_build_object('ok', false, 'error', 'order_already_billed');
      end if;
      return jsonb_build_object('ok', false, 'error', 'no_open_orders');
    end if;

    -- Subtotal recalculado a partir de order_items (D4): o front não manda total.
    select coalesce(sum(coalesce(oi.unit_price, 0) * coalesce(oi.quantity, 0)), 0)
      into v_subtotal
      from public.order_items oi
     where oi.order_id = any (v_new_orders);

    -- Taxa (D12): desligável; cliente não zera a da loja, equipe pode.
    if v_staff then
      v_fee_on := v_fee_on and v_service_fee;
    end if;
    v_fee := case when v_fee_on
                  then round(v_subtotal * v_fee_pct / 100.0, 2)
                  else 0 end;

    -- Cupom validado no servidor (validade, mínimo, limite - D12).
    v_coupon_id := null;
    if v_coupon_code is not null then
      v_check := private.validate_coupon(v_restaurant, v_coupon_code, v_subtotal);
      if coalesce(v_check ->> 'ok', 'false') <> 'true' then
        return v_check;
      end if;
      v_coupon_id := (v_check ->> 'id')::uuid;
      if v_check ->> 'discount_type' = 'percentage' then
        v_coupon_discount := round(
          v_subtotal * (v_check ->> 'discount_value')::numeric / 100.0, 2
        );
        if nullif(v_check ->> 'max_discount_amount', '') is not null then
          v_coupon_discount := least(
            v_coupon_discount, (v_check ->> 'max_discount_amount')::numeric
          );
        end if;
      else
        v_coupon_discount := least((v_check ->> 'discount_value')::numeric, v_subtotal);
      end if;
    end if;

    -- total = subtotal + taxa(subtotal) - desconto + gorjeta (D12).
    v_discount_total := v_manual_discount + v_coupon_discount;
    if v_discount_total > v_subtotal then
      return jsonb_build_object('ok', false, 'error', 'discount_above_total');
    end if;
    v_total := v_subtotal + v_fee - v_discount_total + v_tip;

    begin
      insert into public.bills (
        restaurant_id, table_id, scope, customer_name, total, closed_by,
        status, subtotal, service_fee, discount_amount, tip_amount, coupon_id, paid_amount
      ) values (
        v_restaurant, p_table_id, v_scope,
        case when v_scope = 'pessoa' then v_person else null end,
        v_total, auth.uid(), 'aberta',
        v_subtotal, v_fee, v_discount_total, v_tip,
        v_coupon_id, 0
      )
      returning id into v_bill_id;

      insert into public.bill_orders (bill_id, order_id)
      select v_bill_id, u.order_id from unnest(v_new_orders) as u (order_id);
    exception
      when others then
        return jsonb_build_object('ok', false, 'error', 'db');
    end;

    -- Cupom consumido nesta abertura (a prévia do Caixa não incrementa).
    if v_coupon_id is not null then
      update public.coupons set times_used = times_used + 1 where id = v_coupon_id;
    end if;
  else
    -- 8b. Conta aberta: entra só o que chegou depois; total recalculado com
    --     a composição congelada (a coluna copia a taxa da abertura, D12).
    if coalesce(array_length(v_new_orders, 1), 0) > 0 then
      begin
        insert into public.bill_orders (bill_id, order_id)
        select v_existing.id, u.order_id from unnest(v_new_orders) as u (order_id);
      exception
        when others then
          return jsonb_build_object('ok', false, 'error', 'db');
      end;
    end if;

    v_bill_id := v_existing.id;
    select coalesce(sum(coalesce(oi.unit_price, 0) * coalesce(oi.quantity, 0)), 0)
      into v_subtotal
      from public.bill_orders bo
      join public.order_items oi on oi.order_id = bo.order_id
     where bo.bill_id = v_bill_id;
    v_fee := v_existing.service_fee;
    v_discount_total := v_existing.discount_amount;
    v_tip := v_existing.tip_amount;

    update public.bills
       set subtotal = v_subtotal,
           total = v_subtotal + v_fee - v_discount_total + v_tip
     where id = v_bill_id;
  end if;

  -- Total gravado é o que vale (recalculado acima). Sem p_amount a cobrança
  -- é do SALDO - conta reutilizada já parcialmente paga não é cobrada duas
  -- vezes; p_amount = 1ª parcela do rateio.
  select total, coalesce(paid_amount, 0) into v_total, v_paid
    from public.bills where id = v_bill_id;
  v_amount := case
    when p_amount is null then round(greatest(v_total - v_paid, 0), 2)
    else round(greatest(p_amount, 0), 2)
  end;

  if v_amount <= 0 then
    if p_amount is not null then
      return jsonb_build_object('ok', false, 'error', 'amount_mismatch');
    end if;
    -- Saldo já coberto com a conta ainda 'aberta': quita e devolve o estado.
    perform private.settle_bill(v_bill_id);
    return private._bill_payload(v_bill_id);
  end if;

  -- Troco: só dinheiro; recebido a menos que o que se está recebendo recusa.
  v_received := null;
  v_change := null;
  if v_method = 'cash' and p_received is not null and p_received >= 0 then
    v_received := round(p_received, 2);
    if v_received < v_amount then
      return jsonb_build_object('ok', false, 'error', 'change_negative');
    end if;
    v_change := v_received - v_amount;
  end if;

  -- 9. Registrar o recebimento (mesma regra de idempotência da abertura).
  begin
    insert into public.payment_transactions (
      restaurant_id, bill_id, table_id, scope, customer_name, method, status,
      integration, amount, received_amount, change_amount, idempotency_key,
      created_by, paid_at
    ) values (
      v_restaurant, v_bill_id, p_table_id, v_scope,
      case when v_scope = 'pessoa' then v_person else null end,
      v_method, v_status, v_integration,
      v_amount, v_received, v_change, v_idem, auth.uid(),
      case when v_status = 'approved' then now() else null end
    );
  exception
    when unique_violation then
      return private._bill_payload(v_bill_id);
    when others then
      return jsonb_build_object('ok', false, 'error', 'db');
  end;

  if v_status = 'approved' then
    perform private.settle_bill(v_bill_id);
  end if;

  return private._bill_payload(v_bill_id);
end;
$$;

-- 7.6 Recebimento em conta já aberta (parcial, split ou Pix pendente da Fase
--     3). Mesma lógica de quitação do close_bill.
create or replace function private.register_payment(
  p_bill_id uuid,
  p_method text default 'cash',
  p_amount numeric default null,
  p_received numeric default null,
  p_idem text default null,
  p_status text default 'approved',
  p_integration text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_bill public.bills%rowtype;
  v_check jsonb;
  v_method text;
  v_integration text;
  v_status text := coalesce(p_status, 'approved');
  v_idem text := nullif(trim(coalesce(p_idem, '')), '');
  v_paid numeric;
  v_amount numeric;
  v_received numeric;
  v_change numeric := null;
begin
  select * into v_bill from public.bills where id = p_bill_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'bill_not_found');
  end if;

  -- Baixa manual = equipe de caixa (D7); cliente não dá baixa por aqui.
  if not private.is_member(v_bill.restaurant_id, array['dono', 'gerente', 'caixa']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_status not in ('approved', 'pending') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;

  perform pg_advisory_xact_lock(hashtext(v_bill.table_id::text));

  if v_bill.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'bill_cancelled');
  end if;
  if v_bill.status = 'quitada' then
    return jsonb_build_object('ok', false, 'error', 'bill_already_settled');
  end if;

  if v_idem is not null then
    if exists (
      select 1 from public.payment_transactions
       where restaurant_id = v_bill.restaurant_id and idempotency_key = v_idem
    ) then
      return private._bill_payload(p_bill_id);
    end if;
  end if;

  v_check := private._payment_check(v_bill.restaurant_id, p_method, p_integration);
  if coalesce(v_check ->> 'ok', 'false') <> 'true' then
    return v_check;
  end if;
  v_method := v_check ->> 'method';
  v_integration := v_check ->> 'integration';

  select coalesce(sum(amount), 0) into v_paid
    from public.payment_transactions
   where bill_id = p_bill_id and status = 'approved';

  v_amount := case
    when p_amount is null then round(greatest(v_bill.total - v_paid, 0), 2)
    else round(greatest(p_amount, 0), 2)
  end;
  if v_amount <= 0 then
    -- Saldo zerado com a conta ainda 'aberta' = paid_amount defasado.
    perform private.settle_bill(p_bill_id);
    return jsonb_build_object(
      'ok', false, 'error', 'bill_already_settled'
    );
  end if;

  if v_method = 'cash' and p_received is not null and p_received >= 0 then
    v_received := round(p_received, 2);
    if v_received < v_amount then
      return jsonb_build_object('ok', false, 'error', 'change_negative');
    end if;
    v_change := v_received - v_amount;
  end if;

  begin
    insert into public.payment_transactions (
      restaurant_id, bill_id, table_id, scope, customer_name, method, status,
      integration, amount, received_amount, change_amount, idempotency_key,
      created_by, paid_at
    ) values (
      v_bill.restaurant_id, p_bill_id, v_bill.table_id, v_bill.scope,
      v_bill.customer_name, v_method, v_status, v_integration,
      v_amount, v_received, v_change, v_idem, auth.uid(),
      case when v_status = 'approved' then now() else null end
    );
  exception
    when unique_violation then
      return private._bill_payload(p_bill_id);
    when others then
      return jsonb_build_object('ok', false, 'error', 'db');
  end;

  if v_status = 'approved' then
    perform private.settle_bill(p_bill_id);
  end if;

  return private._bill_payload(p_bill_id);
end;
$$;

-- ------------------------------------------------------------
-- 7.6b Liberar mesa sem faturar (edge case da spec): marca as contas ABERTAS
--     da mesa como 'cancelled' e limpa bill_orders - os pedidos voltam a
--     ficar faturáveis (sem isso a unique de bill_orders os prende na conta
--     cancelada). Chamada logo após private.release_table_session pelo
--     botão "Liberar mesa" do Caixa; sem conta aberta = no-op.
--     Não vai para anon: só a equipe libera mesa sem faturar.
create or replace function private.cancel_open_bill(p_table_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
begin
  if not exists (
    select 1 from public.restaurant_tables where id = p_table_id
  ) then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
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

-- 7.7 GRANTS
--     Criar a RPC dá EXECUTE a PUBLIC por padrão - revogamos e liberamos só
--     para quem pode chamar (Settings → API → Functions é o passo seguinte):
--       close_bill      → anon (cliente abre conta Pix pendente, Fase 4) +
--                         authenticated (caixa) + service_role;
--       register_payment→ authenticated + service_role (nada de anon:
--                         quem não é equipe não dá baixa);
--       settle_bill     → authenticated + service_role (webhook da Fase 3);
--       cancel_open_bill→ authenticated + service_role (liberar sem faturar;
--                         nada de anon: cliente não cancela a própria conta);
--       validate_coupon → authenticated (D7: dono/gerente);
--       _bill_payload / _payment_check = internas, sem grant nenhum.
--     E lembrando: criar a função não a expõe - Settings → API → Functions.
-- ------------------------------------------------------------
revoke all on function private._bill_payload(uuid) from public, anon, authenticated, service_role;
revoke all on function private._payment_check(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function private.validate_coupon(uuid, text, numeric) from public, anon, authenticated, service_role;
revoke all on function private.settle_bill(uuid) from public, anon, authenticated, service_role;
revoke all on function private.cancel_open_bill(uuid) from public, anon, authenticated, service_role;
revoke all on function private.close_bill(uuid, text, text, boolean, numeric, numeric, text, text, numeric, numeric, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function private.register_payment(uuid, text, numeric, numeric, text, text, text)
  from public, anon, authenticated, service_role;

grant execute on function private.validate_coupon(uuid, text, numeric) to authenticated;
grant execute on function private.settle_bill(uuid) to authenticated, service_role;
grant execute on function private.cancel_open_bill(uuid) to authenticated, service_role;
grant execute on function private.close_bill(uuid, text, text, boolean, numeric, numeric, text, text, numeric, numeric, text, text, text)
  to anon, authenticated, service_role;
grant execute on function private.register_payment(uuid, text, numeric, numeric, text, text, text)
  to authenticated, service_role;

-- service_role também precisa ler schema/tables novas pela API (edge
-- functions da Fase 3: pix-charge e payments-webhook).
grant usage on schema private to service_role;

-- ------------------------------------------------------------
-- 8. REALTIME (D14) - sem isto o caixa e o PWA não recebem
--    "Pagamento confirmado". Bloco tolerante a erro, igual ao de 01:612-629.
-- ------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'public.bills',
    'public.payment_transactions'
  ] loop
    begin
      execute format('alter publication supabase_realtime add table %s', t);
    exception
      when duplicate_object then null;   -- já está na publicação
      when undefined_object then null;   -- publicação não existe (setup local)
    end;
  end loop;
end $$;

-- ------------------------------------------------------------
-- 9. LEITURA DO CLIENTE ANÔNIMO (D20) + grants de service_role
--    PWA lê a bill/transação da própria mesa pelo mesmo molde da policy de
--    orders (01:488-499): mesa ativa. O front ancora a consulta no table_id
--    da mesa autenticada pelo gate.
-- ------------------------------------------------------------
drop policy if exists bills_select_qr on public.bills;
create policy bills_select_qr on public.bills
  for select to anon
  using (exists (
    select 1 from public.restaurant_tables t
    where t.id = bills.table_id and t.active = true
  ));
grant select on public.bills to anon;

drop policy if exists payment_transactions_select_qr on public.payment_transactions;
create policy payment_transactions_select_qr on public.payment_transactions
  for select to anon
  using (exists (
    select 1 from public.restaurant_tables t
    where t.id = payment_transactions.table_id and t.active = true
  ));
grant select on public.payment_transactions to anon;

-- service_role (edge functions): bypassa RLS, mas precisa dos grants de tabela.
grant select, insert, update on public.payment_transactions to service_role;
grant select, update on public.bills to service_role;
grant select on public.restaurant_payment_configs to service_role;
grant select on public.coupons to service_role;
grant select on public.bill_orders to service_role;

-- Fim do 14_pagamentos_checkout.sql.
-- DEPOIS DE RODAR: Settings → API → Functions → ligar
-- close_bill, register_payment, settle_bill, cancel_open_bill e validate_coupon
-- (e manter o schema `private` em Exposed schemas).
