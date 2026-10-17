-- S11 — Segredo por mesa no QR (fechar o furo do PIN)
--
-- Problema (revisão externa): `open_table_session` é executável por `anon` e
-- devolvia o PIN para qualquer chamador. Somado a `grant select` de tabela
-- inteira em `restaurant_tables` para `anon` (01, l.587) + a policy
-- `tables_select` que deixa anon ler mesa ativa, um atacante remoto abria
-- todas as mesas pelo slug e roubava todos os PINs — bloqueando os clientes
-- reais (already_open) e injetando pedidos falsos.
--
-- Correção em 3 partes:
--   1. `restaurant_tables.qr_secret` — segredo por mesa (não é o PIN).
--   2. `open_table_session` passa a EXIGIR esse segredo para quem não é
--      membro. Só quem escaneou o QR impresso (que carrega ?chave=) abre a
--      mesa. Quem sabe apenas o número não abre mais.
--   3. O segredo NUNCA é legível por `anon`: grant de coluna só para
--      `authenticated` (equipe). O anon lê mesa sem a coluna.
--
-- ATENÇÃO (o ponto que senão anula tudo): a migração 11 cria
-- `open_table_session(text, integer, text)` — SEM a chave. Adicionar um 4º
-- parâmetro gera uma assinatura NOVA; a 3-arg antiga continuaria existindo e
-- chamável por `anon`, roubando o PIN do mesmo jeito. Por isso esta migração
-- DROPA a 3-arg antes. `create or replace` não muda assinatura — só `drop`.
--
-- Idempotente: rodar no SQL Editor do Supabase. Ordem de publicação:
--   1. ESTA migração;
--   2. front novo (que já manda `p_qr_key` e gera QR com `?chave=`).
--
-- Compat: o `p_qr_key` é `default null` + `is distinct from`, então a recusa
-- só acontece quando a chamada vem SEM a chave certa e o chamar NÃO é membro.
-- Equipe logada (membro) segue abrindo sem chave (mesa de teste/apoio).
--
-- Os QRs impressos ANTES desta mudança não têm `?chave=` e passam a ser
-- recusados para cliente — regenere o QR no QrStudio e reimprima o salão.

-- ------------------------------------------------------------
-- 1. COLUNA DO SEGREDO
--     uuid por mesa. DEFAULT preenche as mesas existentes; NOT NULL trava.
-- ------------------------------------------------------------
alter table public.restaurant_tables
  add column if not exists qr_secret uuid;

update public.restaurant_tables
   set qr_secret = gen_random_uuid()
 where qr_secret is null;

alter table public.restaurant_tables
  alter column qr_secret set not null,
  alter column qr_secret set default gen_random_uuid();

-- ------------------------------------------------------------
-- 2. SEGURANÇA DA COLUNA (o ponto que senão anula tudo)
--     Revoga o SELECT de tabela inteira para anon e reconcede POR COLUNA,
--     sem `qr_secret`. A policy `tables_select` continua valendo por linha
--     (anon só enxerga mesa ativa); a grant por coluna impede `?select=qr_secret`.
--     `authenticated` (equipe) mantém select de tabela — lê o segredo para
--     gerar o QR no QrStudio.
-- ------------------------------------------------------------
revoke select on public.restaurant_tables from anon;
grant select (id, number, seats, location, active,
              session_active, session_opened_by, session_opened_at,
              session_expires_at, session_close_reason)
  on public.restaurant_tables to anon;

-- ------------------------------------------------------------
-- 3. RPC — abrir mesa (requisita o segredo para não-membro)
--     `create or replace` NÃO muda assinatura: adicionar o 4º argumento cria
--     uma função nova e deixaria a 3-arg (sem chave, da migração 11/12) viva
--     e chamável por `anon` — anulando o fix. Então DROPamos a 3-arg primeiro.
-- ------------------------------------------------------------
drop function if exists private.open_table_session(text, integer, text);

create or replace function private.open_table_session(
  p_slug text,
  p_table_number integer,
  p_pin text default null,
  p_qr_key uuid default null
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
  v_secret uuid;
  v_member boolean;
begin
  select id into v_restaurant_id
  from public.restaurants
  where slug = p_slug;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'restaurant_not_found');
  end if;

  select id, active, qr_secret into v_table_id, v_active, v_secret
  from public.restaurant_tables
  where restaurant_id = v_restaurant_id
    and number = p_table_number;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  -- S11: quem não é membro precisa trazer o segredo do QR impresso.
  v_member := private.is_member(v_restaurant_id);
  if not v_member and p_qr_key is distinct from v_secret then
    return jsonb_build_object('ok', false, 'error', 'invalid_qr_key');
  end if;

  -- Gera PIN se não veio (ou veio vazio: '' não é um código válido, S9)
  v_pin := coalesce(nullif(p_pin, ''), lpad(floor(random() * 10000)::text, 4, '0'));
  if v_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  -- Sessão aberta = linha em table_pins (on conflict do nothing).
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
         session_opened_at = now(),
         session_expires_at = now() + interval '15 minutes',
         session_close_reason = null
   where id = v_table_id;

  return jsonb_build_object('ok', true, 'pin', v_pin, 'table_number', p_table_number);
end;
$$;

revoke all on function private.open_table_session(text, integer, text, uuid)
  from public, anon, authenticated;
grant execute on function private.open_table_session(text, integer, text, uuid)
  to anon, authenticated;

-- Fim do 16_qr_segredo_mesa.sql.
