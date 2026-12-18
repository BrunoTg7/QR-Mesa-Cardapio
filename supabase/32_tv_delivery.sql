-- 32. TV de pedidos — canal de delivery (Fase 3)
--
-- A TV (/tv/:token) é pública: o anon não tem select de delivery_orders,
-- então os pedidos de delivery/retirada chegam por uma RPC com o mesmo
-- token da TV. O card da TV usa as mesmas três colunas da cozinha
-- (novo / em produção / pronto) — o status do delivery é traduzido:
--
--   confirmed  -> received   (pedido confirmado, entrou na fila)
--   preparing  -> preparing   (em produção)
--   ready      -> ready       (pronto para sair)
--
-- Pedido online ainda sem pagamento (received) NÃO aparece: a cozinha não
-- começa o preparo antes da confirmação.
--
-- Reversão:
--   drop function if exists private.tv_delivery_orders(text);
--
-- Idempotente: pode rodar mais de uma vez sem erro.

create or replace function private.tv_delivery_orders(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
begin
  -- `tv_token = p_token` nunca casa com null (revogado) nem com token de
  -- outra loja; unique garante no máximo uma linha.
  select id into v_restaurant
    from public.restaurants
   where tv_token = p_token;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;

  return jsonb_build_object(
    'ok', true,
    'orders', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'order_id', o.id,
          'label', coalesce(nullif(split_part(o.customer_name, ' ', 1), ''), 'Cliente'),
          'status', case o.status
                      when 'confirmed' then 'received'
                      when 'preparing' then 'preparing'
                      else 'ready'
                    end,
          'status_changed_at', coalesce(o.ready_at, o.confirmed_at, o.created_at),
          'channel', o.delivery_type,
          'zone', z.name
        )
        order by o.created_at, o.id
      )
      from public.delivery_orders o
      left join public.delivery_zones z on z.id = o.zone_id
      where o.restaurant_id = v_restaurant
        and o.status in ('confirmed', 'preparing', 'ready')
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function private.tv_delivery_orders(text) from public, anon, authenticated;
grant execute on function private.tv_delivery_orders(text) to anon, authenticated;

-- Fim do 32_tv_delivery.sql.
