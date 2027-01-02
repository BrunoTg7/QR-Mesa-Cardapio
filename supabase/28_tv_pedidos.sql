-- 28. TV de pedidos (/tv/:token) - Fase 1, item 2
--
-- Tela PÚBLICA de leitura (sem login) com os pedidos da loja em duas
-- colunas - Preparando (received + preparing) e Pronto (ready). Regras do
-- §3.2 do plano:
--
--   1. Token aleatório (24 bytes em hex), revogável (null = desativada) e
--      trocável - gerido na aba "TV de pedidos" do Operations.
--   2. RPC própria `private.tv_orders(token)`: devolve SÓ número do pedido,
--      primeiro nome do cliente (ou "Mesa N"), status e status_changed_at.
--      Nunca telefone, itens, observações ou valores. O anon NÃO ganha
--      select de orders - o leitor público só enxerga o que a RPC devolve.
--   3. Pedido sinalizado pela régua anti-fraude (requires_confirmation)
--      fica fora da TV até a equipe confirmar no KDS.
--   4. `orders.status_changed_at` (trigger) grava quando o status mudou -
--      é disso que a TV calcula o tempo do "Pronto" na tela (padrão 60s,
--      configurável 10..600 por loja), sobrevivendo a reload da página.
--
-- Segurança: RPC security definer com lookup POR TOKEN - token errado,
-- revogado (null) ou vazio devolve {"ok":false,"error":"invalid_token"}
-- sem nenhum dado; o recorte é sempre por restaurant_id do token (loja A
-- nunca enxerga pedidos da loja B).
--
-- Reversão (drop na ordem inversa):
--   drop function private.tv_orders(text);
--   drop trigger orders_status_changed_at on public.orders;
--   drop function private.orders_status_changed();
--   alter table public.restaurants drop column tv_token,
--                                 drop column tv_ready_hold_seconds;
--   alter table public.orders drop column status_changed_at;
--
-- Idempotente: pode rodar mais de uma vez sem erro. ORDEM DE PUBLICAÇÃO:
-- migração ANTES do front novo (sem ela a rota /tv não acha a RPC; com ela
-- e sem front novo, nada muda no fluxo atual). Depois da migração, habilitar
-- a função `tv_orders` em Settings -> API -> Functions - mesmo passo das
-- demais RPCs privadas.

-- ------------------------------------------------------------
-- 1. RESTAURANTS - token da TV + tempo do "Pronto"
--    tv_token null = TV desativada (unique ignora null, então várias lojas
--    podem estar desativadas sem conflito).
-- ------------------------------------------------------------
alter table public.restaurants
  add column if not exists tv_token text,
  add column if not exists tv_ready_hold_seconds int not null default 60;

create unique index if not exists restaurants_tv_token_key
  on public.restaurants (tv_token);

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.restaurants'::regclass
       and conname = 'restaurants_tv_ready_hold_range'
  ) then
    alter table public.restaurants
      add constraint restaurants_tv_ready_hold_range
      check (tv_ready_hold_seconds between 10 and 600);
  end if;
  -- Entropia mínima do token: 32+ caracteres (o front gera 48 hex = 24
  -- bytes). Impede token "abc" gravado à mão virar a chave da TV.
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.restaurants'::regclass
       and conname = 'restaurants_tv_token_length'
  ) then
    alter table public.restaurants
      add constraint restaurants_tv_token_length
      check (tv_token is null or length(tv_token) >= 32);
  end if;
end $$;

-- ------------------------------------------------------------
-- 2. ORDERS - quando o status mudou (gatilho do "Pronto sai da tela")
--    Adicionada junto com o backfill para o UPDATE de histórico rodar uma
--    única vez (reexecutar a migração não reseta status_changed_at).
-- ------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'orders'
       and column_name = 'status_changed_at'
  ) then
    alter table public.orders
      add column status_changed_at timestamptz not null default now();
    -- Sem histórico de mudança, created_at é a melhor aproximação: pedido
    -- "ready" antigo (migração rodando) some da TV na hora, com o tempo já
    -- vencido.
    update public.orders set status_changed_at = created_at;
  end if;
end $$;

create or replace function private.orders_status_changed() returns trigger
language plpgsql
as $$
begin
  -- Guarda extra: `update of status` dispara mesmo quando o valor não muda
  -- (ex.: regravar o mesmo status) - aí o relógio não pode avançar.
  if new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists orders_status_changed_at on public.orders;
create trigger orders_status_changed_at
  before update of status on public.orders
  for each row
  execute function private.orders_status_changed();

-- ------------------------------------------------------------
-- 3. RPC - leitura da TV (o que /tv/:token consulta a cada 4s)
--    Whitelist de campos: number, label (primeiro nome ou "Mesa N"),
--    status, status_changed_at. customer_phone, itens e valores ficam
--    fora do retorno por construção.
-- ------------------------------------------------------------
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
begin
  -- `tv_token = p_token` nunca casa com null (revogado) nem com token de
  -- outra loja; unique garante no máximo uma linha.
  select id, name, coalesce(tv_ready_hold_seconds, 60)
    into v_restaurant, v_name, v_hold
    from public.restaurants
   where tv_token = p_token;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;

  return jsonb_build_object(
    'ok', true,
    'restaurant', v_name,
    'hold', v_hold,
    'orders', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'number', o.order_number,
          'label', coalesce(nullif(split_part(o.customer_name, ' ', 1), ''),
                            'Mesa ' || t.number),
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

-- ------------------------------------------------------------
-- 4. Grants - o leitor da TV é anon (a rota não tem login). Mesmo molde
--    da migração 20 (revoga o default e publica só o necessário).
-- ------------------------------------------------------------
revoke all on function private.tv_orders(text) from public, anon, authenticated;
grant execute on function private.tv_orders(text) to anon, authenticated;

-- Fim do 28_tv_pedidos.sql.
