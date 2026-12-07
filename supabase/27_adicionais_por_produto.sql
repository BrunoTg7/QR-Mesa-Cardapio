-- 27. Adicionais POR PRODUTO (Fase 1, item 1)
--
-- O catálogo de adicionais continua por loja (`product_extras`) e agora cada
-- produto escolhe quais adicionais ele oferece:
--
--   1. Tabela `product_extra_links` — vínculo produto ↔ adicional da loja
--   2. RLS: select público (o QR precisa saber quais extras valem para cada
--      produto); escrita só dono/gerente E desde que produto e adicional
--      pertençam à mesma loja (nada cross-tenant)
--   3. Backfill de compatibilidade: com a tabela vazia e catálogo populado,
--      liga todos a todos — é o comportamento do front antigo (lista da
--      loja). Regra 4 do plano: a migração é compatível com o front atual.
--   4. `create_order` redefinido: extra precisa estar ligado ao produto do
--      item; avulso da equipe (sem product_id) continua valendo qualquer
--      extra da loja. Preço/total seguem só do catálogo (S11).
--
-- Pedidos antigos não mudam: `order_item_extras.extra_id` é
-- `on delete set null` (01:132) — excluir o adicional mantém a cópia de
-- nome e preço gravada no pedido.
--
-- Reversão: drop da tabela (só os vínculos caem — catálogo e histórico
-- intactos) + reexecutar o corpo de `create_order` de
-- `22_rate_limit_pedido.sql:26-280`.
--
-- Idempotente: pode rodar mais de uma vez sem erro. Ordem de publicação:
-- ANTES do front novo (o backfill mantém o front atual funcionando); depois
-- o dono ajusta os vínculos por produto pela UI.

-- ------------------------------------------------------------
-- 1. TABELA DE VÍNCULO
--    PK (product_id, extra_id) impede vínculo duplicado; índice em
--    extra_id porque o front embute os vínculos a partir do catálogo.
--    `restaurant_id` denormalizado (molde de product_suggestions, 08:20)
--    para o RLS não precisar de join.
-- ------------------------------------------------------------
create table if not exists public.product_extra_links (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  product_id    uuid not null references public.products (id)    on delete cascade,
  extra_id      uuid not null references public.product_extras (id) on delete cascade,
  primary key (product_id, extra_id)
);

create index if not exists idx_product_extra_links_extra
  on public.product_extra_links (extra_id);

-- ------------------------------------------------------------
-- 2. RLS
--    select = público (como products/categories, 01:440)
--    write  = dono/gerente da loja gravada + confere que produto e
--             adicional são da MESMA loja (subqueries no with check)
-- ------------------------------------------------------------
alter table public.product_extra_links enable row level security;

drop policy if exists extra_links_select on public.product_extra_links;
create policy extra_links_select on public.product_extra_links
  for select to anon, authenticated
  using (true);

drop policy if exists extra_links_write on public.product_extra_links;
create policy extra_links_write on public.product_extra_links
  for all to authenticated
  using (private.is_member(restaurant_id, array['dono', 'gerente']))
  with check (
    private.is_member(restaurant_id, array['dono', 'gerente'])
    and exists (
      select 1 from public.products p
       where p.id = product_extra_links.product_id
         and p.restaurant_id = product_extra_links.restaurant_id)
    and exists (
      select 1 from public.product_extras e
       where e.id = product_extra_links.extra_id
         and e.restaurant_id = product_extra_links.restaurant_id)
  );

-- Grants explícitos (a 01 revoga tudo: 01:582)
grant select on public.product_extra_links to anon;
grant select, insert, update, delete on public.product_extra_links to authenticated;

-- ------------------------------------------------------------
-- 3. BACKFILL DE COMPATIBILIDADE (regra 4 do plano)
--    Se a 27 roda com adicionais cadastrados e NENHUM vínculo, liga todos a
--    todos: é exatamente o comportamento do front atual (lista da loja).
--    Catálogo vazio → no-op. Depois do primeiro vínculo ajustado pelo dono,
--    a condição "tabela vazia" deixa de valer e o backfill não age mais.
-- ------------------------------------------------------------
insert into public.product_extra_links (restaurant_id, product_id, extra_id)
select e.restaurant_id, p.id, e.id
  from public.product_extras e
  join public.products p on p.restaurant_id = e.restaurant_id
 where not exists (select 1 from public.product_extra_links);

-- ------------------------------------------------------------
-- 4. create_order — cópia fiel de 22_rate_limit_pedido.sql:26-280 com o
--    bloco "-- 27: extra VINCULADO ao produto do item" acrescentado na
--    validação de catálogo. Assinatura e grants não mudam.
-- ------------------------------------------------------------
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
        -- 27: o extra precisa estar VINCULADO ao produto do item (a loja
        -- escolhe no editor do produto). Item avulso da equipe (sem
        -- product_id) não tem produto que vincular — vale qualquer extra
        -- da loja, como antes.
        if v_product_id is not null and not exists (
             select 1 from public.product_extra_links
              where product_id = v_product_id
                and extra_id = v_extra_id
                and restaurant_id = v_restaurant)
        then
          return jsonb_build_object('ok', false, 'error', 'invalid_item');
        end if;
        -- Extra é cobrado à parte (product_extras.price not null) — entra no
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

      -- Preço/nome gravados são os do catálogo (S11) — mesmo que o cliente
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

-- Fim do 27_adicionais_por_produto.sql.
