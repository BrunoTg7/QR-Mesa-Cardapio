-- 20. Leitura do cliente amarrada à própria mesa (auditoria 2026-10-29, D-6)
--
-- Problema: `orders_select` (01:488-497), `bills_select_qr` (14:1044-1050) e
-- `payment_transactions_select_qr` (14:1053-1059) deixavam `anon` ler pedidos,
-- contas e transações de QUALQUER mesa ativa de QUALQUER loja — bastava
-- conhecer (ou enumerar pelo catálogo) o UUID da mesa. O cliente do QR só
-- precisa ler a PRÓPRIA mesa.
--
-- Solução (o mesmo molde do `open_table_session` da migração 16): a leitura do
-- PWA vira RPC `security definer` que EXIGE o `qr_secret` da mesa — só quem
-- escaneou o QR impresso tem a chave. As policies de leitura `anon` somem:
-- sem chave não há linha. A equipe continua lendo direto (policy membro).
--
-- Observação sobre grants: os grants de SELECT de orders/bills/
-- payment_transactions para `anon` são mantidos de propósito. O limite é a
-- POLICY (sem policy para o role, o Postgres devolve 0 linhas) — e revogar o
-- grant quebraria policies de outras tabelas que fazem subquery em orders
-- para `anon` (ex.: order_items_select e product_suggestions_select, do
-- cardápio público).
--
-- ORDEM DE PUBLICAÇÃO (importante): publique o FRONT PRIMEIRO e esta migração
-- depois. O front novo chama as RPCs e, se o banco ainda não tem esta
-- migração, cai no select direto (fail-open, como o resto do repo). Se a
-- migração entrar antes do front, o aparelho do cliente vê a tela de pedidos
-- vazia até o deploy do front.
--
-- Idempotente: reexecutar recria policies/RPCs/grants sem erro.

-- ------------------------------------------------------------
-- 1. RPC — pedidos da própria mesa (o que o PWA do cliente consulta)
-- ------------------------------------------------------------
create or replace function private.table_orders(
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

  -- Quem não é membro precisa trazer o segredo do QR impresso (mesma régua
  -- do open_table_session, migração 16). Equipe logada lê sem chave.
  if not private.is_member(v_restaurant) and p_qr_key is distinct from v_secret then
    return jsonb_build_object('ok', false, 'error', 'invalid_qr_key');
  end if;

  -- Mesmo recorte do select antigo do front (fetchTableOrders): status
  -- abertos, mais os flags de confirmação que a tela do cliente ignora.
  return jsonb_build_object(
    'ok', true,
    'orders', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', o.id,
          'order_number', o.order_number,
          'customer_name', o.customer_name,
          'customer_phone', o.customer_phone,
          'status', o.status,
          'created_at', o.created_at,
          'requires_confirmation', coalesce(o.requires_confirmation, false),
          'confirmation_reason', o.confirmation_reason,
          'gps_unverified', coalesce(o.gps_unverified, false),
          'table', jsonb_build_array(jsonb_build_object('number', t.number)),
          'order_items', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', oi.id,
                'product_id', oi.product_id,
                'name', oi.name,
                'unit_price', oi.unit_price,
                'quantity', oi.quantity,
                'note', oi.note,
                'doneness', oi.doneness,
                'order_item_extras', coalesce((
                  select jsonb_agg(jsonb_build_object('name', ioe.name))
                    from public.order_item_extras ioe
                   where ioe.order_item_id = oi.id
                ), '[]'::jsonb)
              ) order by oi.id)
            from public.order_items oi where oi.order_id = o.id
          ), '[]'::jsonb)
        ) order by o.created_at desc, o.id
      )
      from public.orders o
      join public.restaurant_tables t on t.id = o.table_id
      where o.table_id = p_table_id
        and o.status in ('received', 'preparing', 'ready')
    ), '[]'::jsonb)
  );
end;
$$;

-- ------------------------------------------------------------
-- 2. RPC — conta aberta da própria mesa (extrato + tela de pagamento)
--     Mesmo recorte de fetchOpenBill (scope mesa, status aberta).
-- ------------------------------------------------------------
create or replace function private.table_bill(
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

  return jsonb_build_object(
    'ok', true,
    'bill', coalesce((
      select jsonb_build_object(
        'id', b.id,
        'subtotal', b.subtotal,
        'service_fee', b.service_fee,
        'discount_amount', b.discount_amount,
        'tip_amount', b.tip_amount,
        'total', b.total,
        'paid_amount', b.paid_amount
      )
      from public.bills b
      where b.table_id = p_table_id
        and b.scope = 'mesa'
        and b.status = 'aberta'
      order by b.created_at desc
      limit 1
    ), 'null'::jsonb)
  );
end;
$$;

-- ------------------------------------------------------------
-- 3. Policies — leitura anon de pedidos/contas/transações some
--     orders_select vira só `authenticated` (membro). Sem policy para o
--     role, o SELECT devolve 0 linhas — é o deny por RLS do projeto.
-- ------------------------------------------------------------
drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders
  for select to authenticated
  using (private.is_member(restaurant_id));

drop policy if exists bills_select_qr on public.bills;
drop policy if exists payment_transactions_select_qr on public.payment_transactions;

-- ------------------------------------------------------------
-- 4. Grants das RPCs (mesmo molde da migração 12, §7)
--     Criar a função não a expõe no Data API — publicar `private` +
--     habilitar as funções em Settings -> API -> Functions.
-- ------------------------------------------------------------
revoke all on function private.table_orders(uuid, uuid) from public, anon, authenticated;
revoke all on function private.table_bill(uuid, uuid) from public, anon, authenticated;
grant execute on function private.table_orders(uuid, uuid) to anon, authenticated;
grant execute on function private.table_bill(uuid, uuid) to anon, authenticated;

-- Fim do 20_leitura_mesa_por_segredo.sql.
