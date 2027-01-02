-- 41. Recibos funcionais + dados do emitente - spec 2026-12-24
--      (docs/superpowers/specs/2026-12-24-recibo-funcional-design.md)
--
-- O "recibo" do produto era um comprovante descartável (janela do navegador,
-- sem CNPJ, sem número, sem guarda). Esta migração cria a base de
-- "documento emitido e guardado" que o módulo fiscal (peça 3) reusa:
--
--   receipts          - um recibo por recebimento (fechação ou parcela), com
--                       número sequencial por restaurante e snapshot jsonb
--                       imutável do documento (itens, pagamentos, emitente).
--                       A 2ª via sobrevive à anonimização/exclusão de
--                       pedidos (migrações 19/26): bill_id pode virar null,
--                       o payload continua íntegro.
--   restaurants.issuer - dados do emitente (razão social, CNPJ/CPF, endereço,
--                       IE…) em jsonb, mesmo padrão de restaurants.theme.
--   restaurants.receipt_seq - contador atômico da numeração (lock de linha
--                       via UPDATE ... RETURNING; a unique de número é o
--                       backstop contra corrida entre caixas).
--
-- Regras:
--   1. Numeração sequencial por restaurante (unique (restaurant_id, number)).
--      Lacunas são aceitas (padrão de nota fiscal) - insert que falha depois
--      do incremento consome o número.
--   2. Escrita SOMENTE pela RPC security definer private.issue_receipt; a
--       equipe lê por RLS (mesmo molde de bills_select). Recibo é imutável:
--       sem UPDATE/DELETE para o cliente - correção é um novo recibo.
--   3. restaurant_id é derivado da conta (bills) - quem paga não manda o
--       restaurante, só a conta.
--   4. Emitente não configurado NÃO bloqueia: o recibo sai com o nome do
--       restaurante (aviso fica na camada de apresentação).
--
-- Deploy: front primeiro (a emissão degrada com receiptFailed sem esta
-- migração), depois este arquivo, depois habilitar em Settings -> API ->
-- Functions: issue_receipt.
--
-- Idempotente: reexecutar recria colunas/tabela/política/RPC sem erro.

begin;

-- ------------------------------------------------------------
-- 1. COLUNAS DO RESTAURANTE (emitente + contador de recibos)
-- ------------------------------------------------------------
alter table public.restaurants
  add column if not exists issuer jsonb not null default '{}'::jsonb;

alter table public.restaurants
  add column if not exists receipt_seq integer not null default 0;

-- ------------------------------------------------------------
-- 2. TABELA DE RECIBOS (snapshot imutável)
-- ------------------------------------------------------------
create table if not exists public.receipts (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  bill_id       uuid references public.bills (id) on delete set null,
  number        integer not null check (number > 0),
  amount        numeric(12, 2) not null check (amount >= 0),
  issued_by     uuid references auth.users (id) on delete set null,
  payload       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  unique (restaurant_id, number)
);

create index if not exists receipts_restaurant_created_idx
  on public.receipts (restaurant_id, created_at desc);
create index if not exists receipts_bill_idx
  on public.receipts (bill_id);

-- ------------------------------------------------------------
-- 3. RLS - leitura para membros; escrita só pela RPC (security definer
--    não passa por RLS). Sem policy de insert/update/delete de propósito.
-- ------------------------------------------------------------
alter table public.receipts enable row level security;

drop policy if exists receipts_select on public.receipts;
create policy receipts_select on public.receipts
  for select to authenticated
  using (private.is_member(restaurant_id));

-- Leitura para a equipe (o RLS filtra por loja); escrita SEM grant - só a
-- RPC security definer insere (molde de cash_sessions na migração 23).
grant select on public.receipts to authenticated;

-- Só leitura para a equipe (molde da 23/caixa): escrita é exclusivo da RPC
-- security definer acima. Sem grant de insert/update/delete de propósito.
grant select on public.receipts to authenticated;

-- ------------------------------------------------------------
-- 4. RPC - EMITIR RECIBO
--    Numeração: incrementa receipt_seq com lock de linha (UPDATE
--    RETURNING) e insere com o número; a unique (restaurant_id, number)
--    é o backstop. Retorno jsonb {ok, …} - molde da migração 14 §7.
-- ------------------------------------------------------------
create or replace function private.issue_receipt(
  p_bill_id uuid,
  p_amount numeric,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_seq integer;
  v_id uuid;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  select restaurant_id into v_restaurant
  from public.bills
  where id = p_bill_id;

  if v_restaurant is null then
    return jsonb_build_object('ok', false, 'error', 'bill_not_found');
  end if;

  if not private.is_member(v_restaurant) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if p_amount is null or p_amount < 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_amount');
  end if;

  update public.restaurants
     set receipt_seq = receipt_seq + 1
   where id = v_restaurant
   returning receipt_seq into v_seq;

  insert into public.receipts (restaurant_id, bill_id, number, amount, issued_by, payload)
  values (v_restaurant, p_bill_id, v_seq, round(p_amount, 2), auth.uid(), coalesce(p_payload, '{}'::jsonb))
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_seq);
end;
$$;

-- ------------------------------------------------------------
-- 5. Grants (mesmo molde das migrações 20/21/23): só authenticated.
--    Habilitar a função em Settings -> API -> Functions.
-- ------------------------------------------------------------
revoke all on function private.issue_receipt(uuid, numeric, jsonb) from public, anon, authenticated;

grant execute on function private.issue_receipt(uuid, numeric, jsonb) to authenticated;

comment on table public.receipts is
  'Recibos numerados (1 por recebimento) com snapshot imutável do documento.';
comment on column public.restaurants.issuer is
  'Dados do emitente do recibo (razão social, CNPJ/CPF, endereço, IE…) - jsonb.';
comment on column public.restaurants.receipt_seq is
  'Contador atômico da numeração de recibos do restaurante.';
comment on function private.issue_receipt(uuid, numeric, jsonb) is
  'Emite recibo numerado para uma conta: valida membro, incrementa receipt_seq e grava o snapshot.';

commit;

-- Fim do 41_recibos_emitente.sql.
