-- ============================================================
-- QR Mesa Cardápio - 35_delivery_orders_revoga_anon.sql
--
-- Endurecimento: o role `anon` não tem NENHUM privilégio direto na tabela
-- `delivery_orders` (pedidos de delivery guardam dados pessoais - nome,
-- telefone, endereço - e não devem ser lidos diretamente).
--
-- A 31_delivery habilita RLS e faz grant só de `authenticated` (membro da
-- loja) e `service_role` (edge functions de checkout/webhook). Porém os
-- DEFAULT PRIVILEGES do Supabase concedem SELECT a `anon` em tabela nova, e
-- o pgTAP 21_delivery (teste 13) exige que o anon nem tenha o privilégio -
-- espera o erro 42501 (sem privilégio), não uma leitura vazia por RLS.
--
-- O acesso do anon continua só pelas RPCs SECURITY DEFINER
-- (delivery_create_order, delivery_track) e a TV por tv_delivery_orders -
-- todas rodam como postgres e ignoram RLS/grants. Revogar o acesso direto
-- não quebra nenhum fluxo; `authenticated` e `service_role` são intactos.
-- ============================================================

revoke all on table public.delivery_orders from anon, PUBLIC;