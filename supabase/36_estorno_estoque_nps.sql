-- ============================================================
-- QR Mesa Cardápio - 36_estorno_estoque_nps.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE: ajustes críticos de operação real.
--
--   1. ESTORNO DE ESTOQUE AO CANCELAR PEDIDO
--      O `decrement_stock` (migração 07) baixa `products.stock_qty` no
--      INSERT de `order_items`, mas nada devolvia o estoque quando o
--      pedido era cancelado. Este gatilho devolve uma única vez, na
--      transição de status para 'cancelled', e marca `orders.stock_restored_at`
--      para impedir estorno duplicado (cancelar → reabrir → cancelar).
--
--   2. NPS PROTEGIDO CONTRA SPAM
--      O insert direto em `nps_ratings` (migração 09) era aberto para
--      anon/authenticated só checando mesa ativa - qualquer bot podia
--      mandar nota 1 repetidamente. A gravação passa a ser SÓ pela RPC
--      `private.nps_submit`, que exige o `qr_secret` da mesa (ou membro
--      da equipe) e valida a nota. O insert direto é revogado.
--
-- ORDEM DE PUBLICAÇÃO: o front novo (`submitNpsRating`) pode ir ANTES
-- desta migração - sem a RPC ele cai no insert direto antigo. Com a
-- migração aplicada e o front antigo, o insert direto é negado (NPS
-- deixa de gravar até o deploy do front). Por isso: front primeiro,
-- depois esta migração.
--
-- Reversão (drop na ordem inversa):
--   drop trigger if exists trg_restore_stock_on_cancel on public.orders;
--   drop function if exists private.restore_stock_on_cancel();
--   alter table public.orders drop column if exists stock_restored_at;
--   drop policy if exists nps_insert on public.nps_ratings;
--   create policy nps_insert on public.nps_ratings for insert to anon, authenticated
--     with check (exists (select 1 from public.restaurant_tables t
--       where t.id = nps_ratings.table_id and t.restaurant_id = nps_ratings.restaurant_id
--         and t.active = true));
--   grant insert on public.nps_ratings to anon;
--   grant insert on public.nps_ratings to authenticated;
--   drop function if exists private.nps_submit(uuid, uuid, smallint, text, text);
--
-- Pode rodar mais de uma vez sem erro. Depende das migrações 01, 07,
-- 09, 11 e 16.
-- ============================================================

-- ------------------------------------------------------------
-- 1. ESTORNO DE ESTOQUE NO CANCELAMENTO
--    `stock_restored_at` é a trava de idempotência: preenchido no mesmo
--    UPDATE que restaura o estoque. O gatilho é BEFORE UPDATE OF status
--    para alterar NEW.stock_restored_at sem um segundo UPDATE (que
--    dispararia gatilhos de novo).
-- ------------------------------------------------------------
alter table public.orders
  add column if not exists stock_restored_at timestamptz;

create or replace function private.restore_stock_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Só a transição para 'cancelled', e só uma vez por pedido.
  if new.status is distinct from 'cancelled'
     or old.status = 'cancelled'
     or new.stock_restored_at is not null then
    return new;
  end if;

  -- Soma por produto (um pedido pode ter o mesmo produto em itens
  -- separados) e devolve só para produtos com controle de estoque
  -- (`stock_qty is not null`); produto apagado tem product_id null.
  update public.products p
     set stock_qty = p.stock_qty + restored.qty
    from (
      select product_id, sum(quantity)::int as qty
        from public.order_items
       where order_id = new.id
         and product_id is not null
       group by product_id
    ) restored
   where p.id = restored.product_id
     and p.stock_qty is not null;

  new.stock_restored_at := now();
  return new;
end;
$$;

drop trigger if exists trg_restore_stock_on_cancel on public.orders;
create trigger trg_restore_stock_on_cancel
before update of status on public.orders
for each row execute function private.restore_stock_on_cancel();

-- Gatilho roda no contexto de quem atualiza `orders` (equipe logada).
revoke all on function private.restore_stock_on_cancel() from public, anon, authenticated;
grant execute on function private.restore_stock_on_cancel() to authenticated, service_role;

-- ------------------------------------------------------------
-- 2. NPS PELA RPC COM SEGREDO DO QR
--    Mesmo molde de `table_orders`/`table_bill` (migração 20) e
--    `waiter_call_create` (migração 29): membro da equipe passa sem
--    chave; cliente anon precisa do `qr_secret` da mesa ativa. Também
--    valida a nota (1-5) e limita o tamanho dos textos.
-- ------------------------------------------------------------
create or replace function private.nps_submit(
  p_table_id uuid,
  p_qr_key uuid,
  p_score smallint,
  p_comment text default '',
  p_guest_name text default ''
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
  v_id uuid;
begin
  if p_score is null or p_score < 1 or p_score > 5 then
    return jsonb_build_object('ok', false, 'error', 'invalid_score');
  end if;

  select restaurant_id, active, qr_secret
    into v_restaurant, v_active, v_secret
    from public.restaurant_tables
   where id = p_table_id;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  if not private.is_member(v_restaurant) and p_qr_key is distinct from v_secret then
    return jsonb_build_object('ok', false, 'error', 'invalid_qr_key');
  end if;

  insert into public.nps_ratings (restaurant_id, table_id, score, comment, guest_name)
  values (
    v_restaurant,
    p_table_id,
    p_score,
    left(btrim(coalesce(p_comment, '')), 1000),
    left(btrim(coalesce(p_guest_name, '')), 80)
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

revoke all on function private.nps_submit(uuid, uuid, smallint, text, text)
  from public, anon, authenticated;
grant execute on function private.nps_submit(uuid, uuid, smallint, text, text)
  to anon, authenticated;

-- Fecha o insert direto: sem policy de insert e sem grant, só a RPC
-- (security definer, dona da função) grava em `nps_ratings`. A leitura
-- de membro (`nps_select`) e o grant de select continuam intactos.
drop policy if exists nps_insert on public.nps_ratings;
revoke insert on public.nps_ratings from anon, authenticated;
grant select on public.nps_ratings to authenticated;

-- Fim do 36_estorno_estoque_nps.sql.
