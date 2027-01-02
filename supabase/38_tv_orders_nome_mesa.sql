-- ============================================================
-- QR Mesa Cardápio - 38_tv_orders_nome_mesa.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE: a TV passa a mostrar NOME e MESA no card
-- do pedido (antes o `label` misturava os dois: primeiro nome OU
-- "Mesa N" quando o cliente não identificou o pedido).
--
--   1. RPC `private.tv_orders` (versão da 37) acrescenta por pedido:
--        'table' → número da mesa (restaurant_tables.number)
--        'name'  → primeiro nome do cliente ('' quando vazio)
--      `label` continua sendo devolvido (front antigo não muda nada).
--
-- PRIVACIDADE: nenhum dado novo - o primeiro nome já vinha no `label`
-- e o número da mesa já vazava pelo fallback 'Mesa ' || number. A
-- whitelist continua mínima: número do pedido, mesa, nome (primeiro),
-- status e timestamp.
--
-- ORDEM DE PUBLICAÇÃO: o front novo funciona ANTES desta migração -
-- sem `table` no retorno, o card cai no `label` de sempre. Com a
-- migração aplicada e o front antigo, os campos novos são ignorados.
--
-- Reversão: recriar a versão da 37 (create or replace function
-- private.tv_orders com o corpo de 37_perfil_redes_tv_branding.sql).
--
-- Pode rodar mais de uma vez sem erro. Depende das migrações 01,
-- 11, 28, 32 e 37.
-- ============================================================

create or replace function private.tv_orders(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_name text;
  v_hold int;
  v_logo_url text;
  v_banner_url text;
  v_theme_color text;
  v_theme jsonb;
  v_city text;
begin
  -- `tv_token = p_token` nunca casa com null (revogado) nem com token de
  -- outra loja; unique garante no máximo uma linha.
  select id, name, coalesce(tv_ready_hold_seconds, 60),
         logo_url, banner_url, theme_color, theme, city
    into v_restaurant, v_name, v_hold,
         v_logo_url, v_banner_url, v_theme_color, v_theme, v_city
    from public.restaurants
   where tv_token = p_token;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;

  return jsonb_build_object(
    'ok', true,
    'restaurant', v_name,
    'hold', v_hold,
    'brand', jsonb_build_object(
      'logo_url', coalesce(v_logo_url, ''),
      'banner_url', coalesce(v_banner_url, ''),
      'theme_color', coalesce(nullif(v_theme_color, ''), '#1e4433'),
      'theme', v_theme,
      'city', coalesce(v_city, '')
    ),
    'orders', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'number', o.order_number,
          'label', coalesce(nullif(split_part(o.customer_name, ' ', 1), ''),
                            'Mesa ' || t.number),
          'table', t.number,
          'name', coalesce(nullif(split_part(o.customer_name, ' ', 1), ''), ''),
          'status', o.status,
          'status_changed_at', o.status_changed_at
        )
        order by o.created_at, o.id)
      from public.orders o
      join public.restaurant_tables t on t.id = o.table_id
      where o.restaurant_id = v_restaurant
        and o.status in ('received', 'preparing', 'ready')
        and coalesce(o.requires_confirmation, false) = false
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function private.tv_orders(text) from public, anon, authenticated;
grant execute on function private.tv_orders(text) to anon, authenticated;

-- Fim do 38_tv_orders_nome_mesa.sql.
