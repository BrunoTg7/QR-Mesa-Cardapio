-- 39. Cancelamento de pedidos (P1 - "cancelar mesa junto com pedido")
--
-- O status `cancelled` já existia desde o 01_schema (e a análise financeira
-- já o ignora) - faltava o CAMINHO até ele:
--
--   1. `private.cancel_table_order` - o cliente do QR cancela o pedido em até
--      60s: mesa ativa + segredo do QR impresso (molde da migração 20),
--      status Aguardando/Preparando e a janela calculada NO SERVIDOR (não dá
--      pra burlar pelo console do navegador). Membro logado (equipe/prévia do
--      painel) passa sem chave e sem janela - qualquer pedido ainda aberto.
--   2. `private.cancel_table` - o "Cancelar mesa" do Caixa: dono/gerente/
--      caixa, ATÔMICA - pedidos abertos da mesa + contas abertas (mesma régua
--      do cancel_open_bill da 25: status + links bill_orders) + sessão
--      liberada (mesma régua do release inlined do settle_bill da 14).
--      Pedidos já pagos ficam intactos (histórico financeiro - regra do 01).
--
-- Delivery tem máquina de estados própria (`delivery_update_status`, 31) -
-- cancelamento de delivery NÃO passa por aqui.
--
-- ORDEM DE PUBLICAÇÃO: front primeiro, migração depois - o front esconde os
-- botões quando a RPC não existe (fail-open do repo, molde da 20). Depois
-- habilitar em Settings -> API -> Functions:
--   cancel_table_order, cancel_table
--
-- Idempotente: reexecutar recria RPCs/grants sem erro.

begin;

-- ------------------------------------------------------------
-- 1. RPC - cancelamento do cliente (janela de 60s no servidor)
-- ------------------------------------------------------------
create or replace function private.cancel_table_order(
  p_table_id uuid,
  p_qr_key uuid,
  p_order_id uuid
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
  v_order public.orders%rowtype;
begin
  select restaurant_id, active, qr_secret
    into v_restaurant, v_active, v_secret
    from public.restaurant_tables where id = p_table_id;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  -- Cliente do QR prova a mesa com o segredo impresso (mesma régua da 20);
  -- equipe logada cancela sem chave (prévia do painel e ações do caixa).
  v_member := private.is_member(v_restaurant);
  if not v_member and p_qr_key is distinct from v_secret then
    return jsonb_build_object('ok', false, 'error', 'invalid_qr_key');
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found or v_order.table_id is distinct from p_table_id then
    return jsonb_build_object('ok', false, 'error', 'order_not_found');
  end if;

  if v_member then
    -- Equipe: qualquer pedido ainda aberto; pago/cancelado fica.
    if v_order.status not in ('received', 'preparing', 'ready') then
      return jsonb_build_object('ok', false, 'error', 'status_not_cancellable');
    end if;
  else
    -- Cliente: só Aguardando/Preparando e dentro dos 60s - a janela é
    -- conferida AQUI, no servidor.
    if v_order.status not in ('received', 'preparing') then
      return jsonb_build_object('ok', false, 'error', 'status_not_cancellable');
    end if;
    if v_order.created_at < now() - interval '60 seconds' then
      return jsonb_build_object('ok', false, 'error', 'window_expired');
    end if;
  end if;

  update public.orders set status = 'cancelled' where id = p_order_id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'cancelled');
end;
$$;

-- ------------------------------------------------------------
-- 2. RPC - "Cancelar mesa" do Caixa (atômica, com papel)
-- ------------------------------------------------------------
create or replace function private.cancel_table(p_table_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_orders uuid[];
  v_bills uuid[];
begin
  select restaurant_id into v_restaurant
    from public.restaurant_tables where id = p_table_id;
  if v_restaurant is null then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  -- Só dono/gerente/caixa cancelam a mesa (a cozinha não desfaz comanda) -
  -- mesma régua do cancel_open_bill (25).
  if auth.uid() is null
     or not private.is_member(v_restaurant, array['dono', 'gerente', 'caixa']) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  -- 1º pedidos abertos (pagos/cancelados ficam intocados - histórico).
  select coalesce(array_agg(id), array[]::uuid[]) into v_orders
    from public.orders
   where table_id = p_table_id
     and status in ('received', 'preparing', 'ready');

  -- 2º contas abertas (mesma régua do cancel_open_bill: status + links).
  select coalesce(array_agg(id), array[]::uuid[]) into v_bills
    from public.bills
   where table_id = p_table_id and status = 'aberta';

  if array_length(v_orders, 1) is not null then
    update public.orders set status = 'cancelled' where id = any (v_orders);
  end if;
  if array_length(v_bills, 1) is not null then
    update public.bills set status = 'cancelled' where id = any (v_bills);
    delete from public.bill_orders where bill_id = any (v_bills);
  end if;

  -- 3º sessão liberada (mesma régua do release inlined do settle_bill, 14).
  update public.restaurant_tables
     set session_active = false, session_opened_by = '', session_opened_at = null,
         session_expires_at = null, session_close_reason = 'manual'
   where id = p_table_id;
  delete from public.table_pins where table_id = p_table_id;

  return jsonb_build_object(
    'ok', true,
    'cancelled_orders', coalesce(array_length(v_orders, 1), 0),
    'cancelled_bills', coalesce(array_length(v_bills, 1), 0)
  );
end;
$$;

-- ------------------------------------------------------------
-- 3. Grants (molde das migrações 14/20/23)
--    cancel_table_order: anon (cliente do QR) + authenticated (equipe).
--    cancel_table: só authenticated - a guarda de papel roda dentro.
-- ------------------------------------------------------------
revoke all on function private.cancel_table_order(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.cancel_table(uuid) from public, anon, authenticated, service_role;
grant execute on function private.cancel_table_order(uuid, uuid, uuid) to anon, authenticated;
grant execute on function private.cancel_table(uuid) to authenticated;

comment on function private.cancel_table(uuid) is
  'Cancela a mesa no Caixa: pedidos abertos + contas abertas + sessão, numa transação só.';
comment on function private.cancel_table_order(uuid, uuid, uuid) is
  'Cliente do QR cancela o próprio pedido em até 60s (janela conferida no servidor).';

commit;

-- Fim do 39_cancelamento_pedidos.sql.