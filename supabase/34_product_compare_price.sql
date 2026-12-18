-- ============================================================
-- QR Mesa Cardápio — 34_product_compare_price.sql
-- "Desconto no prato" (preço promocional por produto).
--
-- Modelo: `compare_at_price` é o preço "DE" (original/referência), OPCIONAL,
-- usado SÓ para exibição — quando maior que `price`, o cardápio mostra
-- "~~R$ 50~~ R$ 35". O preço COBRADO continua sendo `price` (inalterado).
--
-- Por que assim (e não um `promo_price` que substitui o preço):
--   - `create_order` (salão) e `delivery_create_order` já leem `products.price`
--     do catálogo NO SERVIDOR (regra inegociável: preço recalculado no servidor).
--     Com `compare_at_price` sendo só display, o cálculo de pedido NÃO muda —
--     zero risco na conta. O dono define o preço que cobra em `price` e o
--     "de" riscado em `compare_at_price`.
--   - Relatórios/total usam `price` (o que de fato foi cobrado).
--
-- Migração idempotente: pode rodar mais de uma vez.
-- ============================================================

alter table public.products
  add column if not exists compare_at_price numeric(10, 2)
  check (compare_at_price is null or compare_at_price >= 0);

-- Comentário na coluna (documenta a semântica no banco)
comment on column public.products.compare_at_price is
  'Preço "de" (original/referência), opcional, só para exibição riscada no cardápio quando > price. O preço cobrado é sempre `price`.';

-- Fim do 34_product_compare_price.sql.
