-- 22. Rate limit de pedidos por mesa (auditoria 2026-10-29, item 11)
--
-- Problema: `create_order` não tinha NENHUMA régua de frequência - um
-- aparelho (ou um script) podia disparar pedidos em loop e inundar o KDS,
-- as tabelas de pedidos e o alerta da equipe.
--
-- Solução: no máximo **8 pedidos criados por mesa nos últimos 60 segundos**;
-- passou disso, a RPC devolve `{ok:false, error:'rate_limited'}` ANTES de
-- qualquer insert. Observação honesta: o Supabase/PostgREST NÃO expõe o IP
-- do chamador ao SQL (só JWT/claims), então a régua é por **mesa** - é a
-- identidade que o QR traz e a que o flood de fato usa (mesmo aparelho,
-- mesma mesa). Se um dia o IP for necessário, entra no mesmo bloco via
-- `current_setting('request.headers', true)`.
--
-- A função é redefinida inteira (mesmo molde da migração 12, que já
-- redefiniu a da 11): o corpo é uma cópia fiel de
-- `12_sessao_ociosa.sql:227-470` com o bloco `rate_limited` logo após a
-- checagem de mesa ativa. Grants não mudam (mesma assinatura).
--
-- Front: `rate_limited` ganha tradução em ORDER_ERROR_MESSAGES
-- (src/lib/realdata.ts). Sem ordem de deploy obrigatória: front antigo com
-- esta migração cai na mensagem genérica de erro de pedido (fail-open).
--
-- Idempotente: reexecutar recria a função sem erro.

create or replace function private.create_order(
  p_table_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_items jsonb,
  p_pin text,
  p_gps_unverified boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
  v_active boolean;
  v_member boolean;
  v_check jsonb;
  v_total numeric := 0;
  v_recent numeric := 0;
  v_limit numeric := 0;
  v_reasons text[] := array[]::text[];
  v_requires boolean := false;
  v_order_id uuid;
  v_item_id uuid;
  v_elem jsonb;
  v_extra jsonb;
  -- Revisão (S11): preço/nome SEMPRE vêm do catálogo, nunca do payload do
  -- cliente. Guardamos aqui o que o banco autorizou para cada item.
  v_product_id uuid;
  v_extra_id uuid;
  v_unit_price numeric;
  v_product_name text;
  v_extra_price numeric;
  v_extra_name text;
  v_qty int;
  v_catalog_total numeric := 0;
begin
  select restaurant_id, active into v_restaurant, v_active
    from public.restaurant_tables where id = p_table_id;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  -- RATE LIMIT (auditoria 2026-10-29, item 11): 8 pedidos criados por mesa
  -- em 60 segundos. Conta linhas de `orders` da própria mesa (a RPC roda
  -- como security definer, então a policy não atrapalha a contagem). Roda
  -- antes do PIN/validação: um flood não precisa passar por nada além da
  -- checagem de mesa pra ser recusado barato.
  if (select count(*) from public.orders
       where table_id = p_table_id
         and created_at > now() - interval '60 seconds') >= 8 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty_cart');
  end if;

  -- 2. PIN (D1): membro do restaurante (painel) entra sem PIN.
  v_member := private.is_member(v_restaurant);
  if not v_member then
    v_check := private._check_pin(p_table_id, p_pin);
    if coalesce(v_check ->> 'ok', 'false') <> 'true' then
      return v_check;
    end if;
  end if;

  -- 3. VALIDAÇÃO DE CATÁLOGO (S11): o total e o valor de cada item vêm do
  --    banco, nunca do payload. Antes o `p_items` trazia `unit_price`/`price`
  --    livres, então um pedido malicioso pagava R$ 0,01 num produto de R$ 120
  --    (e ainda burlava a régua de valor alto, que somava o mesmo número
  --    falsificado). Agora: produto precisa existir, pertencer a este
  --    restaurante e estar disponível; extras idem. Quantity é travada em
  --    1..99 pra não inflar total nem estoque.
  for v_elem in select * from jsonb_array_elements(p_items)
  loop
    v_product_id := nullif(v_elem ->> 'product_id', '')::uuid;
    v_qty := coalesce((v_elem ->> 'quantity')::int, 0);
    if v_qty < 1 or v_qty > 99 then
      return jsonb_build_object('ok', false, 'error', 'invalid_item');
    end if;

    if v_product_id is null then
      -- Item avulso (sem produto no catálogo): só a equipe logada pode
      -- criar; cliente do QR não "inventa" item com preço livre.
      if not v_member then
        return jsonb_build_object('ok', false, 'error', 'invalid_item');
      end if;
      v_unit_price := coalesce((v_elem ->> 'unit_price')::numeric, 0);
      v_product_name := left(coalesce(v_elem ->> 'name', 'Item'), 200);
    else
      select name, price into v_product_name, v_unit_price
        from public.products
       where id = v_product_id
         and restaurant_id = v_restaurant
         and available;
      if not found then
        return jsonb_build_object('ok', false, 'error', 'invalid_item');
      end if;
      v_product_name := left(coalesce(v_product_name, 'Item'), 200);
    end if;

    -- Extras: se vierem, precisam existir/pertencer/estar disponíveis.
    for v_extra in
      select * from jsonb_array_elements(
        case when jsonb_typeof(v_elem -> 'extras') = 'array'
             then (v_elem -> 'extras') else '[]'::jsonb end)
    loop
      v_extra_id := nullif(v_extra ->> 'extra_id', '')::uuid;
      if v_extra_id is null then
        if not v_member then
          return jsonb_build_object('ok', false, 'error', 'invalid_item');
        end if;
        v_extra_price := 0;                 -- avulso da equipe não compõe o total
      else
        select name, price into v_extra_name, v_extra_price
          from public.product_extras
         where id = v_extra_id
           and restaurant_id = v_restaurant
           and available;
        if not found then
          return jsonb_build_object('ok', false, 'error', 'invalid_item');
        end if;
        -- Extra é cobrado à parte (product_extras.price not null) - entra no
        -- total que alimenta a régua de valor alto, senão dava pra passar do
        -- limite só de extras.
        v_catalog_total := v_catalog_total + (v_extra_price * v_qty);
      end if;
    end loop;

    v_catalog_total := v_catalog_total + (v_unit_price * v_qty);
  end loop;

  -- Total autorizado pelo catálogo (alimenta a régua de valor alto adiante).
  v_total := v_catalog_total;

  -- Soma da mesa em 10 minutos (já vem de order_items gravados = preço real).
  select coalesce(sum(coalesce(oi.unit_price, 0) * coalesce(oi.quantity, 0)), 0)
    into v_recent
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
   where o.table_id = p_table_id
     and o.created_at > now() - interval '10 minutes';

  select coalesce((security_settings ->> 'highValueThreshold')::numeric, 0)
    into v_limit
    from public.restaurants where id = v_restaurant;
  if v_limit is null or v_limit <= 0 then
    v_limit := 0;                 -- D17: <= 0 desliga só a régua de valor
  end if;

  -- 4. Só pedido de cliente é flaggado (D16). Motivo guarda as partes que
  --    valeram, unidas por "+" (KDS separa e junta por " · ").
  if not v_member then
    if v_limit > 0 and v_total >= v_limit then
      v_reasons := v_reasons || 'value';
    end if;
    if v_limit > 0 and v_recent >= v_limit then
      v_reasons := v_reasons || 'accumulated';
    end if;
    if p_gps_unverified is true then
      v_reasons := v_reasons || 'gps';
    end if;
    v_requires := coalesce(array_length(v_reasons, 1), 0) > 0;
  end if;

  begin
    insert into public.orders (
      id, restaurant_id, table_id, customer_name, customer_phone, status,
      gps_unverified, requires_confirmation, confirmation_reason
    ) values (
      gen_random_uuid(), v_restaurant, p_table_id,
      coalesce(nullif(trim(p_customer_name), ''), 'Cliente'),
      nullif(trim(coalesce(p_customer_phone, '')), ''),
      'received',
      coalesce(p_gps_unverified, false),
      v_requires,
      array_to_string(v_reasons, '+')
    )
    returning id into v_order_id;

    for v_elem in select value from jsonb_array_elements(p_items) loop
      v_item_id := gen_random_uuid();
      v_product_id := nullif(v_elem ->> 'product_id', '')::uuid;
      v_qty := greatest(coalesce((v_elem ->> 'quantity')::int, 1), 1);

      -- Preço/nome gravados são os do catálogo (S11) - mesmo que o cliente
      -- mandasse outro valor, o que entra na conta e no KDS é o real.
      if v_product_id is null then
        v_product_name := left(coalesce(v_elem ->> 'name', 'Item'), 200);
        v_unit_price := coalesce((v_elem ->> 'unit_price')::numeric, 0);
      else
        select name, price into v_product_name, v_unit_price
          from public.products
         where id = v_product_id and restaurant_id = v_restaurant and available;
      end if;

      insert into public.order_items (
        id, order_id, product_id, name, unit_price, quantity, note, doneness
      ) values (
        v_item_id,
        v_order_id,
        v_product_id,
        coalesce(v_product_name, 'Item'),
        coalesce(v_unit_price, 0),
        v_qty,
        coalesce(v_elem ->> 'note', ''),
        nullif(v_elem ->> 'doneness', '')
      );

      for v_extra in select value from jsonb_array_elements(
        case when jsonb_typeof(v_elem -> 'extras') = 'array'
             then (v_elem -> 'extras') else '[]'::jsonb end
      ) loop
        v_extra_id := nullif(v_extra ->> 'extra_id', '')::uuid;
        if v_extra_id is null then
          v_extra_name := left(coalesce(v_extra ->> 'name', 'Extra'), 200);
          v_extra_price := coalesce((v_extra ->> 'price')::numeric, 0);
        else
          select name, price into v_extra_name, v_extra_price
            from public.product_extras
           where id = v_extra_id and restaurant_id = v_restaurant and available;
        end if;

        insert into public.order_item_extras (order_item_id, extra_id, name, price)
        values (
          v_item_id,
          v_extra_id,
          coalesce(v_extra_name, 'Extra'),
          coalesce(v_extra_price, 0)
        )
        on conflict (order_item_id, name) do nothing;
      end loop;
    end loop;
  exception
    when others then
      -- O trigger decrement_stock (07) levanta "Estoque insuficiente" e o
      -- rollback do bloco desfaz o pedido inteiro (nada de pedido pela metade).
      if sqlerrm like '%Estoque insuficiente%' then
        return jsonb_build_object('ok', false, 'error', 'stock');
      end if;
      return jsonb_build_object('ok', false, 'error', 'db');
  end;

  -- S9 (D27): o relógio de ociosidade some no 1º pedido. Sem esta linha o
  -- modal voltaria a aparecer se os pedidos da mesa fossem fechados.
  update public.restaurant_tables
     set session_expires_at = null
   where id = p_table_id and session_active;

  return jsonb_build_object('ok', true, 'order_id', v_order_id);
end;
$$;

-- Fim do 22_rate_limit_pedido.sql.
