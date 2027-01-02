-- S9 - Sessão ociosa e expulsão ao liberar a mesa (espec:
-- docs/superpowers/specs/2026-10-05-s9-sessao-ociosa-e-expulsao-design.md)
--
-- Idempotente: rodar no SQL Editor do Supabase. Ordem de publicação (D35):
--   1. esta migração;
--   2. Settings -> API -> Functions: ligar `keep_table_session` e
--      `end_table_session` (mesma lista onde `private` foi exposto);
--   3. (opcional, recomendado) habilitar a extensão pg_cron;
--   4. publicar o front novo.
--
-- ATENÇÃO: os itens 2 e 3 recriam funções definidas em
-- `11_seguranca_comanda.sql`. Se re-executar a 11, rode esta de novo em
-- seguida - senão o relógio e a correção do `open` voltam ao estado antigo.

-- ------------------------------------------------------------
-- 1. COLUNAS DO RELÓGIO
--     `session_expires_at` nasce null: mesa livre ou comanda já pedida (D27).
--     `session_close_reason` só é lido enquanto `session_active = false` (D32):
--     'idle' (cron/aparelho), 'self' (cliente encerrou) e 'manual' (Caixa).
--     Os 15 minutos daqui são a constante IDLE_WARNING_MS (5 min de aviso)
--     do front em src/Customer.tsx (S9, D25) - mude as duas juntas.
-- ------------------------------------------------------------
alter table public.restaurant_tables
  add column if not exists session_expires_at timestamptz,
  add column if not exists session_close_reason text;

-- ------------------------------------------------------------
-- 2. RPC - abrir mesa (mesma da 11 + 2 correções do S9)
--     a) `nullif(p_pin, '')`: o front mandava `pin: ""` e o `coalesce` antigo
--        gerava `invalid_pin` no QR real (bug 1 do spec);
--     b) abre já com o relógio: `session_expires_at = now() + 15 min`.
-- ------------------------------------------------------------
create or replace function private.open_table_session(
  p_slug text,
  p_table_number integer,
  p_pin text default null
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
begin
  -- Busca restaurante pelo slug
  select id into v_restaurant_id
  from public.restaurants
  where slug = p_slug;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'restaurant_not_found');
  end if;

  -- Busca mesa pelo número dentro do restaurante
  select id, active into v_table_id, v_active
  from public.restaurant_tables
  where restaurant_id = v_restaurant_id
    and number = p_table_number;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'table_inactive');
  end if;

  -- Gera PIN se não veio (ou veio vazio: '' não é um código válido, S9)
  v_pin := coalesce(nullif(p_pin, ''), lpad(floor(random() * 10000)::text, 4, '0'));
  if v_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  -- Tenta inserir PIN (sessão aberta = linha em table_pins)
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

-- ------------------------------------------------------------
-- 3. RPC - "Continuar na mesa" (D26: +15 min a partir do clique)
--     Valida pelo `_check_pin` como as demais (D29): gasta tentativa.
--     Sessão já vencida não ressuscita (`expired`).
-- ------------------------------------------------------------
create or replace function private.keep_table_session(p_table_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_active boolean;
  v_expires timestamptz;
  v_check jsonb;
begin
  select session_active, session_expires_at
    into v_active, v_expires
    from public.restaurant_tables where id = p_table_id;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', false, 'error', 'no_session');
  end if;

  v_check := private._check_pin(p_table_id, p_pin);
  if coalesce(v_check ->> 'ok', 'false') <> 'true' then
    return v_check;                       -- pin_invalid / pin_locked / no_session
  end if;

  if v_expires is null or v_expires <= now() then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;

  update public.restaurant_tables
     set session_expires_at = now() + interval '15 minutes'
   where id = p_table_id
  returning session_expires_at into v_expires;

  return jsonb_build_object('ok', true, 'expires_at', v_expires);
end;
$$;

-- ------------------------------------------------------------
-- 4. RPC - encerrar a sessão do aparelho (e fallback do cron)
--     1. mesa inexistente/inativa -> {ok:true} (idempotente: o aparelho pode
--        bater em cima do cron ou de outro aparelho);
--     2. `_check_pin` (D29) - um anônimo com o PIN é o dono da comanda;
--     3. sem `p_before_expiry` só fecha mesa já vencida (`not_expired`) -
--        quem tem o PIN não fecha mesa alheia fora da hora; o "Encerrar
--        agora" do modal manda `true`;
--     4. fecha preservando `session_expires_at` (é a prova que alimenta o
--        texto do aviso no aparelho alheio) e grava o motivo (D32).
-- ------------------------------------------------------------
create or replace function private.end_table_session(
  p_table_id uuid,
  p_pin text,
  p_before_expiry boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_active boolean;
  v_expires timestamptz;
  v_check jsonb;
begin
  select session_active, session_expires_at
    into v_active, v_expires
    from public.restaurant_tables where id = p_table_id;
  if not found or v_active is distinct from true then
    return jsonb_build_object('ok', true);
  end if;

  v_check := private._check_pin(p_table_id, p_pin);
  if coalesce(v_check ->> 'ok', 'false') <> 'true' then
    return v_check;
  end if;

  if coalesce(p_before_expiry, false) is not true
     and (v_expires is null or v_expires > now()) then
    return jsonb_build_object('ok', false, 'error', 'not_expired');
  end if;

  update public.restaurant_tables
     set session_active = false,
         session_opened_by = '',
         session_opened_at = null,
         session_close_reason = case when now() >= v_expires then 'idle' else 'self' end
   where id = p_table_id;
  delete from public.table_pins where table_id = p_table_id;

  return jsonb_build_object('ok', true);
end;
$$;

-- ------------------------------------------------------------
-- 5. RPC - liberar mesa (Liberar Mesa do Caixa + fechar conta)
--     Mesma da 11, agora zerando o relógio e marcando 'manual' (D32).
-- ------------------------------------------------------------
create or replace function private.release_table_session(p_table_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant uuid;
begin
  select restaurant_id into v_restaurant
    from public.restaurant_tables where id = p_table_id;
  if not found then
    return;                       -- mesa já não existe: no-op
  end if;
  if not private.is_member(v_restaurant) then
    raise exception 'Você não tem permissão para liberar esta mesa.'
      using errcode = '42501';
  end if;

  update public.restaurant_tables
     set session_active = false, session_opened_by = '', session_opened_at = null,
         session_expires_at = null, session_close_reason = 'manual'
   where id = p_table_id;
  delete from public.table_pins where table_id = p_table_id;
end;
$$;

-- ------------------------------------------------------------
-- 6. RPC - criar pedido (mesma da 11 + D27 do S9)
--     Depois do insert do pedido o relógio some: quem já pediu é comanda de
--     Caixa, não alvo da regra de ociosidade. Idempotente - vale para todo
--     pedido da sessão e desliga também o cron (expires null = não expira).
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

  -- 4. Só pedido de cliente é flagrado (D16). Motivo guarda as partes que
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

-- ------------------------------------------------------------
-- 7. GRANTS (mesmo molde da 11, linhas 481-495)
--     `_check_pin` continua sem grant (rotina interna). As 2 RPCs novas
--     viram públicas para anon/authenticated - é o front do QR que as chama.
--     E lembrando: criar a função não a expõe - Settings -> API -> Functions.
-- ------------------------------------------------------------
revoke all on function private.keep_table_session(uuid, text) from public, anon, authenticated;
revoke all on function private.end_table_session(uuid, text, boolean) from public, anon, authenticated;
grant execute on function private.keep_table_session(uuid, text) to anon, authenticated;
grant execute on function private.end_table_session(uuid, text, boolean) to anon, authenticated;

-- ------------------------------------------------------------
-- 8. pg_cron (best-effort, D30) - fecha mesa expirada sem pedido, a cada
--     minuto, mesmo com o navegador do cliente fechado. Sem a extensão o
--     bloco avisa no SQL Editor e o fallback é o próprio aparelho.
--     `session_expires_at` não é zerado aqui de propósito: é a prova que
--     alimenta o texto do aviso no aparelho alheio.
-- ------------------------------------------------------------
do $$
begin
  begin
    -- remove o job anterior (a versão do pg_cron que não tem o nome único
    -- chega a duplicar; unschedule por nome pode falhar se não existe)
    perform cron.unschedule('s9-mesa-ociosa');
  exception when others then
    null;
  end;

  perform cron.schedule('s9-mesa-ociosa', '* * * * *', $job$
    with closed as (
      update public.restaurant_tables t
         set session_active = false,
             session_opened_by = '',
             session_opened_at = null,
             session_close_reason = 'idle'
       where t.session_active
         and t.session_expires_at is not null
         and t.session_expires_at < now()
         and not exists (
           select 1 from public.orders o
            where o.table_id = t.id
              and o.created_at >= t.session_opened_at
         )
      returning t.id
    )
    delete from public.table_pins where table_id in (select id from closed);
  $job$);
exception when others then
  raise notice 'pg_cron indisponivel (%): fallback no aparelho cobre', sqlerrm;
end $$;

-- Fim do 12_sessao_ociosa.sql.
