-- 16_exclusao_conta_lgpd.sql - exclusão de conta com retenção (migração 26).
--
-- O que valida (desenho aprovado pelo dono em 2026-12-05, FASE0.md §3):
--   1-3.  autorização da RPC: outsider → forbidden, equipe → has_team,
--         assinatura ativa → subscription_active (NADA é apagado antes
--         desses três testes passarem);
--   4.    dono exclui a própria loja (trial) → ok;
--   5-9.  o túmulo: deleted_at, status 'excluido', identidade zerada,
--         slug novo, publicado = false;
--   10-18. operacional APAGADO: cardápio, adicionais, sugestões,
--         config de pagamento, TOKENS da loja, cupons, NPS, PINs;
--   19-20. mesas RETIDAS como estrutura (FK dos pedidos) mas mortas
--         (todas inativas);
--   21-26. financeiro RETIDO e anonimizado (pedido vira 'Cliente',
--         telefone/conta zerados, obs. do item, pagador/BR Code e
--         texto do caixa apagados - varredura de dado pessoal de
--         06/12/2026);
--   27.   perfil do dono anônimo;
--   28-30. RLS do túmulo: dono não vê, super admin vê, dono não tem
--         mais DELETE direto em restaurants (só a RPC);
--   31.   retry idempotente (falha da edge no meio não reprocessa);
--   32.   prazo de retenção configurável (retention_policy);
--   33-34. purga no fim do prazo: a vencida some, a recente fica.
begin;
create extension if not exists pgtap;

select plan(34);

-- ---------------------------------------------------------------
-- Seed (superusuário)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d1600000-0000-4000-8000-000000000001', 'dono16@teste.local'),
  ('d1600000-0000-4000-8000-000000000002', 'equipe16@teste.local'),
  ('d1600000-0000-4000-8000-000000000003', 'fora16@teste.local');

-- A = exclusão de verdade (trial); B = assinatura ativa; C = tem equipe
insert into public.restaurants
  (id, owner_id, name, slug, plan, status, monthly_price, trial_ends_at,
   published, city, address, phone, description, hours)
values
  ('a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1600000-0000-4000-8000-000000000001',
   'Loja 16 A', 'teste-lgpd-16-a', 'basico', 'teste', 49.90,
   now() + interval '7 days', true, 'São Paulo', 'Rua das Flores, 123',
   '(11) 99999-0000', 'Casa boa', 'Seg a Sex'),
  ('b1600000-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'd1600000-0000-4000-8000-000000000001',
   'Loja 16 B', 'teste-lgpd-16-b', 'profissional', 'ativo', 89.90,
   null, false, null, '', '', '', ''),
  ('c1600000-cccc-4ccc-8ccc-ccccccccccc1', 'd1600000-0000-4000-8000-000000000001',
   'Loja 16 C', 'teste-lgpd-16-c', 'basico', 'teste', 49.90,
   now() + interval '7 days', false, null, '', '', '', '');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd1600000-0000-4000-8000-000000000001', 'dono'),
  ('b1600000-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'd1600000-0000-4000-8000-000000000001', 'dono'),
  ('c1600000-cccc-4ccc-8ccc-ccccccccccc1', 'd1600000-0000-4000-8000-000000000001', 'dono'),
  ('c1600000-cccc-4ccc-8ccc-ccccccccccc1', 'd1600000-0000-4000-8000-000000000002', 'caixa');

-- Conteúdo da loja A (o que precisa sumir vs o que precisa ficar)
insert into public.categories (id, restaurant_id, name) values
  ('c1600016-0000-4000-8000-000000000001', 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Bebidas');

insert into public.products (id, restaurant_id, category_id, name, price) values
  ('f1600016-0000-4000-8000-000000000001', 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'c1600016-0000-4000-8000-000000000001', 'Suco de laranja', 12.00),
  ('f1600016-0000-4000-8000-000000000002', 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'c1600016-0000-4000-8000-000000000001', 'Bolo de fubá', 18.00);

insert into public.product_extras (id, restaurant_id, name, price) values
  ('e1600016-0000-4000-8000-000000000001', 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Gelo', 2.00);

insert into public.product_suggestions (restaurant_id, product_id, suggested_id) values
  ('a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'f1600016-0000-4000-8000-000000000001',
   'f1600016-0000-4000-8000-000000000002');

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7c160016-0000-4000-8000-000000000001', 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true);

insert into public.table_pins (table_id, pin_code) values
  ('7c160016-0000-4000-8000-000000000001', '1234');

insert into public.orders (id, restaurant_id, table_id, customer_name, customer_phone) values
  ('0d160016-0000-4000-8000-000000000001', 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c160016-0000-4000-8000-000000000001', 'Maria Silva', '11999990000');

insert into public.order_items (id, order_id, product_id, name, unit_price, quantity, note) values
  ('17160016-0000-4000-8000-000000000001', '0d160016-0000-4000-8000-000000000001',
   'f1600016-0000-4000-8000-000000000001', 'Suco de laranja', 12.00, 1,
   'Alergia a amendoim, sem casca por favor');

insert into public.bills (id, restaurant_id, table_id, total, status, customer_name) values
  ('b1600016-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c160016-0000-4000-8000-000000000001', 40, 'aberta', 'Maria Silva');

insert into public.coupons (id, restaurant_id, code, discount_type, discount_value, valid_until) values
  ('16160016-0000-4000-8000-000000000001', 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'FESTA10', 'percentage', 10, now() + interval '30 days');

insert into public.nps_ratings (restaurant_id, table_id, score, comment, guest_name) values
  ('a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   '7c160016-0000-4000-8000-000000000001', 5, 'Ótimo', 'Maria');

insert into public.restaurant_payment_configs
  (restaurant_id, static_pix_key, static_pix_holder, static_pix_city)
values
  ('a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11999990000', 'Maria Silva', 'São Paulo');

insert into private.payment_secrets (restaurant_id, mp_access_token, mp_webhook_secret)
values
  ('a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'APP_USR-TESTE-NAO-USAR', 'segredo-teste');

-- Financeiro com dado pessoal que precisa morrer na exclusão (pagador,
-- BR Code do Pix, observações do caixa)
insert into public.payment_transactions
  (id, restaurant_id, bill_id, table_id, scope, customer_name, method, status,
   integration, amount, external_id, qr_payload, qr_image, created_by)
values
  ('aa160016-0000-4000-8000-000000000001', 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'b1600016-bbbb-4bbb-8bbb-bbbbbbbbbbb1', '7c160016-0000-4000-8000-000000000001',
   'pessoa', 'Maria Silva', 'pix', 'approved', 'mercadopago', 40.00,
   'mp-teste-16', '000201BR.GOV.BCB.PIX-nome-do-titular', 'iVBORw0KGgo=',
   'd1600000-0000-4000-8000-000000000001');

insert into public.cash_sessions
  (id, restaurant_id, status, opened_by, opened_at, opening_amount, notes)
values
  ('ca160016-0000-4000-8000-000000000001', 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'aberta', 'd1600000-0000-4000-8000-000000000001', now(), 100.00,
   'Troco devolvido errado ao cliente Pedro');

insert into public.cash_movements
  (id, restaurant_id, session_id, kind, amount, reason, created_by)
values
  ('cb160016-0000-4000-8000-000000000001', 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca160016-0000-4000-8000-000000000001', 'sangria', 50.00,
   'Pagou o fornecedor João em dinheiro', 'd1600000-0000-4000-8000-000000000001');

-- ---------------------------------------------------------------
-- 1. outsider não exclui loja alheia
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d1600000-0000-4000-8000-000000000003","role":"authenticated"}';

select is(
  (private.close_restaurant_account('a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1') ->> 'error'),
  'forbidden',
  'fora da equipe não exclui loja alheia'
);

-- ---------------------------------------------------------------
-- 2-3. travas ANTES de apagar qualquer coisa
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d1600000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.close_restaurant_account('c1600000-cccc-4ccc-8ccc-ccccccccccc1') ->> 'error'),
  'has_team',
  'loja com equipe é recusada (409 has_team)'
);

select is(
  (private.close_restaurant_account('b1600000-bbbb-4bbb-8bbb-bbbbbbbbbbb1') ->> 'error'),
  'subscription_active',
  'assinatura ativa é recusada (409 subscription_active)'
);

-- ---------------------------------------------------------------
-- 4. dono exclui a própria loja (trial)
-- ---------------------------------------------------------------
select is(
  (private.close_restaurant_account('a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1') ->> 'ok'),
  'true',
  'dono exclui a própria loja'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 5-9. o túmulo
-- ---------------------------------------------------------------
select is(
  (select deleted_at is not null from public.restaurants
    where id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  true,
  'loja fica registrada com deleted_at (retém o financeiro)'
);

select is(
  (select status from public.restaurants
    where id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  'excluido',
  'status vira ''excluido'' (some das views públicas)'
);

select is(
  (select name from public.restaurants
    where id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  'Restaurante excluído',
  'identidade da loja zerada'
);

select ok(
  (select slug like 'excluido-%' from public.restaurants
    where id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  'slug novo derruba o link público antigo'
);

select is(
  (select published from public.restaurants
    where id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  false,
  'loja sai do ar (published = false)'
);

-- ---------------------------------------------------------------
-- 10-18. operacional apagado
-- ---------------------------------------------------------------
select is(
  (select count(*) from public.products
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint, 'produtos apagados');

select is(
  (select count(*) from public.categories
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint, 'categorias apagadas');

select is(
  (select count(*) from public.product_extras
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint, 'adicionais apagados');

select is(
  (select count(*) from public.product_suggestions
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint, 'sugestões apagadas');

select is(
  (select count(*) from public.restaurant_payment_configs
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint, 'configuração de pagamento apagada');

select is(
  (select count(*) from private.payment_secrets
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint, 'tokens MP da loja apagados');

select is(
  (select count(*) from public.coupons
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint, 'cupons apagados');

select is(
  (select count(*) from public.nps_ratings
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint, 'avaliações apagadas');

select is(
  (select count(*) from public.table_pins
   where table_id = '7c160016-0000-4000-8000-000000000001'),
  0::bigint, 'PINs das mesas apagados');

-- ---------------------------------------------------------------
-- 19-20. mesas RETIDAS (FK de pedidos/contas) mas mortas
-- ---------------------------------------------------------------
select is(
  (select count(*) from public.restaurant_tables
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and not is_counter),
  1::bigint,
  'mesa física fica como estrutura (o financeiro retido aponta para ela)'
);

select is(
  (select count(*) from public.restaurant_tables
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and active),
  0::bigint,
  'nenhuma mesa ativa → QR antigo não abre mais'
);

-- ---------------------------------------------------------------
-- 21-26. financeiro RETIDO e anonimizado
-- ---------------------------------------------------------------
select is(
  (select count(*) from public.orders
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and customer_name = 'Cliente'
      and customer_phone is null),
  1::bigint,
  'pedido retido sem nome/telefone do cliente'
);

select is(
  (select count(*) from public.order_items
    where order_id = '0d160016-0000-4000-8000-000000000001'
      and note = ''),
  1::bigint,
  'observação de texto livre do pedido é zerada'
);

select is(
  (select count(*) from public.bills
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and customer_name is null),
  1::bigint,
  'conta retida sem nome do cliente'
);

select is(
  (select count(*) from public.payment_transactions
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and customer_name is null
      and qr_payload is null
      and qr_image is null),
  1::bigint,
  'pagador e BR Code do Pix anonimizados'
);

select is(
  (select count(*) from public.cash_sessions
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and notes is null),
  1::bigint,
  'observação do caixa zerada'
);

select is(
  (select count(*) from public.cash_movements
    where restaurant_id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and reason = ''),
  1::bigint,
  'motivo de sangria/suprimento zerado'
);

-- ---------------------------------------------------------------
-- 27. perfil do dono anônimo
-- ---------------------------------------------------------------
select is(
  (select count(*) from public.profiles
    where id = 'd1600000-0000-4000-8000-000000000001'
      and name = 'Conta excluída'
      and email is null),
  1::bigint,
  'perfil do dono sem dado pessoal'
);

-- ---------------------------------------------------------------
-- 28. dono não enxerga mais a loja excluída (RLS do túmulo)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d1600000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select count(*) from public.restaurants
    where id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  0::bigint,
  'dono não vê o túmulo da própria loja'
);

-- ---------------------------------------------------------------
-- 29. dono não tem mais DELETE direto em restaurants (só a RPC)
-- ---------------------------------------------------------------
-- CTE com DELETE também precisa ser o topo do statement.
with d as (
  delete from public.restaurants
   where id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
   returning 1
)
select is(
  (select count(*) from d),
  0::bigint,
  'DELETE direto do dono não afeta mais nenhuma linha'
);

-- ---------------------------------------------------------------
-- 30. super admin segue enxergando o túmulo (suporte/auditoria)
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d1600000-0000-4000-8000-000000000003","role":"authenticated",
    "app_metadata":{"role":"super_admin"}}';

select is(
  (select count(*) from public.restaurants
    where id = 'a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  1::bigint,
  'super admin enxerga o túmulo'
);

-- ---------------------------------------------------------------
-- 31. retry idempotente (edge falhou no meio → rodar de novo)
-- ---------------------------------------------------------------
set local request.jwt.claims to
  '{"sub":"d1600000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (private.close_restaurant_account('a1600000-aaaa-4aaa-8aaa-aaaaaaaaaaa1') ->> 'already'),
  'true',
  'segunda chamada é no-op (já excluída)'
);

reset role;
set local request.jwt.claims to '';

-- ---------------------------------------------------------------
-- 32. prazo de retenção configurável
-- ---------------------------------------------------------------
update private.retention_policy
   set financial_retention_days = 30, updated_at = now()
 where id;

select is(
  (select financial_retention_days from private.retention_policy where id),
  30,
  'prazo de retenção é configurável (aguarda validação jurídica)'
);

-- ---------------------------------------------------------------
-- 33-34. purga no fim do prazo
-- ---------------------------------------------------------------
insert into public.restaurants (id, name, slug, status, deleted_at) values
  ('e1600000-eeee-4eee-8eee-eeeeeeeeeee1', 'Restaurante excluído',
   'excluido-old16a', 'excluido', now() - interval '40 days'),
  ('e1600000-eeee-4eee-8eee-eeeeeeeeeee2', 'Restaurante excluído',
   'excluido-new16b', 'excluido', now() - interval '2 days');

select private.purge_expired_accounts();

select is(
  (select count(*) from public.restaurants
    where id = 'e1600000-eeee-4eee-8eee-eeeeeeeeeee1'),
  0::bigint,
  'loja excluída há mais de 30 dias é purgada'
);

select is(
  (select count(*) from public.restaurants
    where id = 'e1600000-eeee-4eee-8eee-eeeeeeeeeee2'),
  1::bigint,
  'loja excluída há 2 dias ainda está na retenção'
);

select finish();
rollback;
