-- ============================================================
-- QR Mesa Cardápio — 07_produto_estoque_horario.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE: S4 — estoque dinâmico + cardápio programado.
--   1. Coluna stock_qty (null = sem controle, 0 = esgotado)
--   2. Coluna schedule (array de janelas jsonb, []/null = sempre à venda)
--   3. Trigger AFTER INSERT em order_items que baixa o estoque por quantidade
--
-- Pode rodar mais de uma vez sem erro.
--
-- Sem ALTER de RLS: o modelo do estoque é o mesmo do `available` (D6 do spec) —
-- anon continua vendo as linhas e o front filtra. Nenhuma policy nova.
-- ============================================================

-- ------------------------------------------------------------
-- 1. ESTOQUE
--    `null` = produto sem controle de estoque (a maioria); `0` = esgotado.
--    Sem default: a coluna nasce vazia, o form do painel nasce com o campo
--    desligado (D1 do spec S4).
-- ------------------------------------------------------------
alter table public.products
  add column if not exists stock_qty int
  check (stock_qty is null or stock_qty >= 0);

-- ------------------------------------------------------------
-- 2. VENDAS AGENDADAS
--    jsonb com array de janelas { days: int[], from: "HH:MM", to: "HH:MM" }.
--    `to < from` = janela cruza a meia-noite (D8 do spec S4).
--    Sem default e sem check: o normalizador do front (`normalizeWindows`)
--    é quem descarta lixo — o banco guarda o que o form mandar (D2).
-- ------------------------------------------------------------
alter table public.products
  add column if not exists schedule jsonb;

-- ------------------------------------------------------------
-- 3. TRIGGER DE BAIXA
--    D4 do spec S4: baixa atômica, por quantidade, com lock de linha —
--    cobre o pedido do QR e o pedido lançado no painel, com zero mudança no
--    front do caminho de pedido. `SECURITY DEFINER` porque o anon não tem
--    UPDATE em `products` e o trigger roda dentro do insert de `order_items`.
--
--    UPDATE condicional (guards `is not null` e `>= NEW.quantity`) faz três
--    coisas de uma vez: trava a linha, serializa concorrência e garante que
--    o estoque nunca fique negativo.
-- ------------------------------------------------------------
create or replace function private.decrement_stock()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  controlled boolean;
begin
  if NEW.product_id is null then
    return NEW;               -- produto apagado: FK set null, sem baixa
  end if;

  update public.products
     set stock_qty = stock_qty - NEW.quantity
   where id = NEW.product_id
     and stock_qty is not null
     and stock_qty >= NEW.quantity;

  if found then
    return NEW;
  end if;

  select stock_qty is not null into controlled
    from public.products where id = NEW.product_id;
  if controlled then
    raise exception 'Estoque insuficiente'
      using errcode = 'P0001';
  end if;
  return NEW;                  -- sem controle de estoque (null): segue
end;
$$;

-- Sem restore de estoque: hoje nada deleta/edita `order_items` (D5 do spec
-- S4). Se isso mudar, o trigger par é a próxima peça — este arquivo é a
-- referência.
drop trigger if exists trg_decrement_stock on public.order_items;
create trigger trg_decrement_stock
after insert on public.order_items
for each row execute function private.decrement_stock();

grant execute on function private.decrement_stock() to anon, authenticated;

-- Fim do 07_produto_estoque_horario.sql.
