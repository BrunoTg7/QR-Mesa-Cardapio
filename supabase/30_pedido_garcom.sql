-- 30. Pedido pelo garçom + gate de plano (Fase 2, desenho aprovado 07/12/2026)
--
--   1. papel 'garcom' no check de restaurant_members.role (o role é TEXT com
--      check - não é enum, então o valor novo entra na MESMA migração que o
--      usa, regra da §4.1 do plano não se aplica);
--   2. orders.created_by - quem lançou o pedido (default auth.uid(): equipe
--      logada grava o próprio uid, QR fica nulo). FK p/ auth.users SET NULL;
--   3. orders.request_id + índice único (restaurant_id, request_id) -
--      idempotência: envio repetido por falha de rede não duplica o pedido;
--   4. GATE DE PLANO: pedido de EQUIPE (membro logado) exige plano
--      'profissional' - decisão da Fase 0 §1.1 (só no Profissional: pedido
--      pelo garçom). Cliente do QR (não-membro) continua livre nos dois
--      planos. Mensagem nova: 'plan_required';
--   5. policies excluem garçom de: PIN da mesa (segredo da operação) e
--      product_suggestions (gestão de cardápio).
--
-- Por que o gate mora SÓ na RPC e não em trigger: desde a migração 11 (D15,
-- 11:175) o INSERT direto em orders/order_items/order_item_extras é
-- revogado para anon E authenticated - a private.create_order é o ÚNICO
-- caminho de escrita de pedido pela API (o teste 04 já garante isso com
-- 42501). Nenhum gatilho é preciso.
--
-- O que NÃO muda (já travado ou irrelevante, registrado para revisão):
--   - financeiro/caixa/pagamentos: garçom já fica de fora por array de
--     papéis em bills_insert, close_bill, settle_bill, register_payment,
--     cancel_open_bill, caixa do dia, validate_coupon e pix-charge;
--   - gestão: members_* é só owner, restaurants_update/categories/products
--     são dono/gerente, find_profile_by_email é dono/gerente - tudo automático;
--   - config de pagamento: leitura é PÚBLICA de propósito (o PWA do cliente
--     lê a chave Pix - 14:60-64); os tokens ficam em private.payment_secrets
--     (sem grant) e a ESCRITA é dono/gerente - garçom não alcança nada aqui;
--   - leitura de qr_secret em restaurant_tables segue qualquer membro (só
--     vale dentro da própria loja - mesmo poder de ler pedidos, já permitido).
--
-- Compatível com o front atual (regra 4: migração antes do front): parâmetro
-- novo tem default null (o front velho chama com os 6 argumentos de sempre);
-- único efeito no front antigo é a recusa plan_required em loja Básica, que
-- é exatamente o gate. Pedidos antigos não mudam (colunas novas são null).
--
-- Reversão:
--   drop function if exists private.create_order(uuid, text, text, jsonb, text, boolean, uuid);
--   (restaurar corpo + grants: git show <commit>:supabase/30_pedido_garcom.sql
--    ou o corpo de 27_adicionais_por_produto.sql:97-363 com grants de 11:489-496)
--   alter table public.orders drop column if exists created_by;
--   alter table public.orders drop column if exists request_id;
--   drop index if exists uq_orders_restaurant_request;
--   (restaurar policies: table_pins_read/table_pins_write de 11:133-154 e
--    suggestions_write de 08:46-49)
--   alter table public.restaurant_members drop constraint restaurant_members_role_check;
--   alter table public.restaurant_members add constraint restaurant_members_role_check
--     check (role in ('dono', 'gerente', 'cozinha', 'caixa'));
--
-- Idempotente: pode rodar mais de uma vez sem erro.

-- ------------------------------------------------------------
-- 1. PAPEL 'garcom'
--    O check nasce inline em 01:46 e recebe nome padrão
--    (restaurant_members_role_check), mas produção pode ter drift de nome:
--    o DO derruba QUALQUER check de role que existir e recria o padrão com
--    os 5 valores. Aditivo: front antigo nunca manda 'garcom'.
-- ------------------------------------------------------------
do $$
declare
  c record;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.restaurant_members'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) like '%role%'
  loop
    execute format('alter table public.restaurant_members drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.restaurant_members
  add constraint restaurant_members_role_check
  check (role in ('dono', 'gerente', 'cozinha', 'caixa', 'garcom'));

-- ------------------------------------------------------------
-- 2. QUEM LANÇOU + CHAVE DE IDEMPOTÊNCIA
--    created_by com default auth.uid(): a RPC roda como security definer,
--    mas auth.uid() lê o JWT do chamador - equipe grava o próprio uid, QR
--    (anon sem sub) e seeds de teste ficam nulos. Colunas novas = pedidos
--    antigos inalterados (null).
--    Índice ÚNICO por (loja, request_id): a mesma chave de um cliente não
--    pode colidir com a de outra loja; NULLs (QR sem chave) não conflitam.
-- ------------------------------------------------------------
alter table public.orders
  add column if not exists created_by uuid
    references auth.users (id) on delete set null
    default auth.uid(),
  add column if not exists request_id uuid;

create unique index if not exists uq_orders_restaurant_request
  on public.orders (restaurant_id, request_id);

-- ------------------------------------------------------------
-- 3. POLICIES EXCLUINDO O GARÇOM (segredo e gestão de cardápio)
--    Papéis antigos mantêm EXATAMENTE o acesso de antes (array com os 4
--    valores atuais) - zero regressão, só o papel novo fica de fora.
-- ------------------------------------------------------------
-- 3.1 PIN da mesa: garçom não lê nem regenera (11:133-154 sem a restrição).
drop policy if exists table_pins_read on public.table_pins;
create policy table_pins_read on public.table_pins
  for select to authenticated
  using (exists (
    select 1 from public.restaurant_tables t
    where t.id = table_pins.table_id
      and private.is_member(t.restaurant_id,
                            array['dono', 'gerente', 'cozinha', 'caixa'])
  ));

drop policy if exists table_pins_write on public.table_pins;
create policy table_pins_write on public.table_pins
  for all
  using (exists (
    select 1 from public.restaurant_tables t
    where t.id = table_pins.table_id
      and private.is_member(t.restaurant_id,
                            array['dono', 'gerente', 'cozinha', 'caixa'])
  ))
  with check (exists (
    select 1 from public.restaurant_tables t
    where t.id = table_pins.table_id
      and private.is_member(t.restaurant_id,
                            array['dono', 'gerente', 'cozinha', 'caixa'])
  ));

-- 3.2 Sugestões do cardápio: escrita era qualquer membro (08:46-49, gap da
--     Fase 0 §2.2.6) - garçom fica de fora; os demais seguem iguais.
drop policy if exists suggestions_write on public.product_suggestions;
create policy suggestions_write on public.product_suggestions
  for all
  using (private.is_member(restaurant_id,
                           array['dono', 'gerente', 'cozinha', 'caixa']))
  with check (private.is_member(restaurant_id,
                                array['dono', 'gerente', 'cozinha', 'caixa']));

-- ------------------------------------------------------------
-- 4. create_order - cópia fiel de 27_adicionais_por_produto.sql:97-363 com
--    três blocos novos (comentados "-- 30:") + parâmetro p_request_id.
--    Assinatura ganha 1 parâmetro com DEFAULT: a antiga é removida antes
--    para o PostgREST não ver sobrecarga ambígua; grants refeitos no fim.
-- ------------------------------------------------------------

-- 4.0 some com a assinatura antiga (6 argumentos) - vira ambiguidade no
--     PostgRPC se ficar junto da nova
drop function if exists private.create_order(uuid, text, text, jsonb, text, boolean);

create or replace function private.create_order(
  p_table_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_items jsonb,
  p_pin text,
  p_gps_unverified boolean,
  p_request_id uuid default null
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

  -- 30 (D1). GATE DE PLANO: pedido de EQUIPE (membro logado) só existe no
  -- Profissional (decisão da Fase 0 §1.1). Cliente do QR (não-membro)
  -- continua livre nos dois planos. A create_order é o único caminho de
  -- escrita de pedido pela API (insert direto revogado na 11:175), então o
  -- gate mora aqui. Trial segue o plano escolhido no cadastro.
  if v_member and coalesce(
       (select plan from public.restaurants where id = v_restaurant), 'basico'
     ) <> 'profissional'
  then
    return jsonb_build_object('ok', false, 'error', 'plan_required');
  end if;

  -- 30 (D3). IDEMPOTÊNCIA: retry do mesmo envio (mesma request_id da MESMA
  -- loja) devolve o pedido já criado em vez de duplicar. O índice único
  -- (restaurant_id, request_id) fecha a corrida de dois retries juntos -
  -- o handler de unique_violation lá embaixo devolve a linha vencedora.
  if p_request_id is not null then
    select id into v_order_id
      from public.orders
     where restaurant_id = v_restaurant
       and request_id = p_request_id;
    if found then
      return jsonb_build_object('ok', true, 'order_id', v_order_id, 'duplicate', true);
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
        -- product_id) não tem produto que vincular - vale qualquer extra
        -- da loja, como antes.
        if v_product_id is not null and not exists (
             select 1 from public.product_extra_links
              where product_id = v_product_id
                and extra_id = v_extra_id
                and restaurant_id = v_restaurant)
        then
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
    -- created_by NÃO vem no INSERT: o default auth.uid() da coluna (30 §2)
    -- grava o chamador - equipe logada tem uid, QR (anon) fica nulo.
    insert into public.orders (
      id, restaurant_id, table_id, customer_name, customer_phone, status,
      gps_unverified, requires_confirmation, confirmation_reason,
      request_id
    ) values (
      gen_random_uuid(), v_restaurant, p_table_id,
      coalesce(nullif(trim(p_customer_name), ''), 'Cliente'),
      nullif(trim(coalesce(p_customer_phone, '')), ''),
      'received',
      coalesce(p_gps_unverified, false),
      v_requires,
      array_to_string(v_reasons, '+'),
      p_request_id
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
             then (v_elem -> 'extras') else '[]'::jsonb end)
      loop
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
    when unique_violation then
      -- 30 (D3): corrida de retry - a outra chamada com a MESMA request_id
      -- gravou primeiro; devolve o pedido dela (escopo por loja). Qualquer
      -- outro unique violation (praticamente impossível: ids aleatórios)
      -- cai no mesmo resultado só depois de não achar a chave.
      if p_request_id is not null then
        select id into v_order_id
          from public.orders
         where restaurant_id = v_restaurant
           and request_id = p_request_id;
        if v_order_id is not null then
          return jsonb_build_object('ok', true, 'order_id', v_order_id, 'duplicate', true);
        end if;
      end if;
      return jsonb_build_object('ok', false, 'error', 'db');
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

-- 4.1 GRANTS da nova assinatura (molde de 11:489-496). O default cobre o
--     front atual: ele continua mandando os 6 argumentos de sempre.
revoke all on function private.create_order(uuid, text, text, jsonb, text, boolean, uuid)
  from public, anon, authenticated;
grant execute on function private.create_order(uuid, text, text, jsonb, text, boolean, uuid)
  to anon, authenticated;

-- Fim da 30_pedido_garcom.sql.
