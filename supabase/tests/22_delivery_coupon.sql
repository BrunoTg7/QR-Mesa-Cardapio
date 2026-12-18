-- 22_delivery_coupon.sql — cupom no delivery + tempo de preparo no tracking
-- (migração 33_delivery_coupon.sql; planos A1 e A2).
--
-- O que valida:
--   1-5.   cupom FIXO (BEMVINDO10): desconto abatido, total recalculado,
--          coupon_code gravado, times_used incrementado
--   6-8.   cupom PERCENTUAL (PERCENT15): 15% do subtotal
--   9-10.  percentual com teto (max_discount_amount) respeitado
--   11.    cupom inexistente → coupon_invalid
--   12.    cupom expirado → coupon_expired
--   13-14. cupom com usage_limit: 1º passa, 2º → coupon_limit
--   15.    cupom com min_order_value acima do subtotal → coupon_invalid
--   16.    cupom de OUTRA loja → coupon_invalid (isolamento)
--   17-18. delivery_coupon_preview devolve o desconto e NÃO consome o limite
--   19-21. delivery_track devolve prep_time_min + discount_cents + coupon_code
--   22.    pedido sem cupom: discount_cents = 0, total = subtotal + taxa
--
-- Seed como superusuário; impersonação via set local role + jwt claims.
begin;
create extension if not exists pgtap;

select plan(22);

-- ---------------------------------------------------------------
-- Seed (superusuário)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d2200000-0000-4000-8000-000000000001', 'donop22@teste.local');

insert into public.restaurants (id, owner_id, name, slug, plan) values
  ('a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2200000-0000-4000-8000-000000000001',
   'Loja P 22', 'teste-delivery-22-p', 'profissional'),
  ('b2200000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd2200000-0000-4000-8000-000000000001',
   'Loja B 22', 'teste-delivery-22-b', 'profissional');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2200000-0000-4000-8000-000000000001', 'dono'),
  ('b2200000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'd2200000-0000-4000-8000-000000000001', 'dono');

insert into public.categories (id, restaurant_id, name) values
  ('ca220000-0000-4000-8000-00000000000a', 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Lanches');

-- Produto único: R$ 30,00 (3000 centavos) — subtotal previsível nos testes.
insert into public.products (id, restaurant_id, category_id, name, price, available, stock_qty) values
  ('9a220000-0000-4000-8000-00000000000a', 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca220000-0000-4000-8000-00000000000a', 'X-Burger', 30.00, true, 1000);

-- Settings: delivery + retirada ligados, sem mínimo, preparo 25 min.
-- hours = '[]' (sem janelas de venda = loja sempre aberta; a coluna é NOT NULL).
insert into public.delivery_settings (restaurant_id, enabled, takeout_enabled, min_order_cents, prep_time_min, hours)
values ('a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', true, true, 0, 25, '[]'::jsonb);

-- Zona: taxa R$ 5,00 (500 centavos), sem mínimo próprio.
do $$
declare
  v_zona uuid;
begin
  insert into public.delivery_zones (restaurant_id, name, fee_cents, min_order_cents, polygon, active)
  values ('a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Centro', 500, 0,
          '{"type":"Polygon","coordinates":[[[-40,-20],[-40,-19],[-39,-19],[-39,-20],[-40,-20]]]}'::jsonb, true)
  returning id into v_zona;

  -- Cupons da loja A
  insert into public.coupons (restaurant_id, code, discount_type, discount_value, min_order_value, max_discount_amount, valid_from, valid_until, usage_limit, times_used, is_active)
  values
    ('a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'BEMVINDO10', 'fixed', 10.00, 0, null,
     now() - interval '1 day', now() + interval '30 day', null, 0, true),
    ('a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'PERCENT15', 'percentage', 15.00, 0, 20.00,
     now() - interval '1 day', now() + interval '30 day', null, 0, true),
    ('a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'EXPIRADO', 'fixed', 10.00, 0, null,
     now() - interval '30 day', now() - interval '1 day', null, 0, true),
    ('a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'LIMITE1', 'fixed', 5.00, 0, null,
     now() - interval '1 day', now() + interval '30 day', 1, 0, true),
    ('a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'MIN50', 'fixed', 10.00, 50.00, null,
     now() - interval '1 day', now() + interval '30 day', null, 0, true),
    -- Cupom da loja B (tentativa de uso cruzado)
    ('b2200000-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'SOB2', 'fixed', 2.00, 0, null,
     now() - interval '1 day', now() + interval '30 day', null, 0, true);
end $$;

-- ---------------------------------------------------------------
-- 1-5. Cupom FIXO BEMVINDO10 (subtotal 3000 → desconto 1000 → total 2500)
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.delivery_create_order(
     'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Cliente Cupom', '81999990020', 'cliente20@teste.local', 'Rua Z, 1', null, null,
     '[{"product_id":"9a220000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'online', 'delivery', null, 'BEMVINDO10'
   ) ->> 'ok'),
  'true', 'pedido com cupom fixo é criado'
);

reset role;

select is(
  (select discount_cents from public.delivery_orders where customer_phone = '81999990020'),
  1000, 'cupom fixo abate 1000 centavos'
);

select is(
  (select coupon_code from public.delivery_orders where customer_phone = '81999990020'),
  'BEMVINDO10', 'código do cupom gravado no pedido (snapshot)'
);

select is(
  (select total_cents from public.delivery_orders where customer_phone = '81999990020'),
  2500, 'total recalculado no servidor (3000 - 1000 + 500 = 2500)'
);

select is(
  (select times_used from public.coupons where code = 'BEMVINDO10'),
  1, 'times_used incrementado ao usar o cupom'
);

-- ---------------------------------------------------------------
-- 6-8. Cupom PERCENTUAL PERCENT15 (15% de 3000 = 450 → total 3050)
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.delivery_create_order(
     'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Cliente Pct', '81999990021', 'cliente21@teste.local', 'Rua Z, 2', null, null,
     '[{"product_id":"9a220000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'online', 'delivery', null, 'PERCENT15'
   ) ->> 'discount_cents'),
  '450', 'percentual 15% de 3000 = 450'
);

reset role;

select is(
  (select total_cents from public.delivery_orders where customer_phone = '81999990021'),
  3050, 'total com percentual (3000 - 450 + 500 = 3050)'
);

-- ---------------------------------------------------------------
-- 9-10. Percentual com TETO: 15% de 30000 = 4500, mas max é 2000 → 2000
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.delivery_create_order(
     'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Cliente Teto', '81999990022', 'cliente22@teste.local', 'Rua Z, 3', null, null,
     '[{"product_id":"9a220000-0000-4000-8000-00000000000a","quantity":10}]'::jsonb,
     'online', 'delivery', null, 'PERCENT15'
   ) ->> 'discount_cents'),
  '2000', 'percentual respeita o teto max_discount_amount (2000)'
);

reset role;

select is(
  (select total_cents from public.delivery_orders where customer_phone = '81999990022'),
  28500, 'total com teto (30000 - 2000 + 500 = 28500)'
);

-- ---------------------------------------------------------------
-- 11. Cupom inexistente → coupon_invalid
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.delivery_create_order(
     'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Cliente Invalido', '81999990023', 'cliente23@teste.local', 'Rua Z, 4', null, null,
     '[{"product_id":"9a220000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'online', 'delivery', null, 'NAOEXISTE'
   ) ->> 'error'),
  'coupon_invalid', 'cupom inexistente é recusado'
);

-- ---------------------------------------------------------------
-- 12. Cupom expirado → coupon_expired
-- ---------------------------------------------------------------
select is(
  (private.delivery_create_order(
     'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Cliente Expirado', '81999990024', 'cliente24@teste.local', 'Rua Z, 5', null, null,
     '[{"product_id":"9a220000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'online', 'delivery', null, 'EXPIRADO'
   ) ->> 'error'),
  'coupon_expired', 'cupom expirado é recusado'
);

-- ---------------------------------------------------------------
-- 13-14. Cupom com usage_limit=1: 1º ok, 2º → coupon_limit
-- ---------------------------------------------------------------
select is(
  (private.delivery_create_order(
     'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Cliente Limite 1', '81999990025', 'cliente25@teste.local', 'Rua Z, 6', null, null,
     '[{"product_id":"9a220000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'online', 'delivery', null, 'LIMITE1'
   ) ->> 'ok'),
  'true', 'cupom com limite: primeiro uso passa'
);

select is(
  (private.delivery_create_order(
     'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Cliente Limite 2', '81999990026', 'cliente26@teste.local', 'Rua Z, 7', null, null,
     '[{"product_id":"9a220000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'online', 'delivery', null, 'LIMITE1'
   ) ->> 'error'),
  'coupon_limit', 'cupom com limite: segundo uso é recusado'
);

-- ---------------------------------------------------------------
-- 15. Cupom com min_order_value (R$50) acima do subtotal (R$30) → invalid
-- ---------------------------------------------------------------
select is(
  (private.delivery_create_order(
     'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Cliente Min', '81999990027', 'cliente27@teste.local', 'Rua Z, 8', null, null,
     '[{"product_id":"9a220000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'online', 'delivery', null, 'MIN50'
   ) ->> 'error'),
  'coupon_invalid', 'cupom exige valor mínimo e o subtotal não atinge'
);

-- ---------------------------------------------------------------
-- 16. Cupom de OUTRA loja → coupon_invalid (isolamento multitenant)
-- ---------------------------------------------------------------
select is(
  (private.delivery_create_order(
     'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Cliente Cross', '81999990028', 'cliente28@teste.local', 'Rua Z, 9', null, null,
     '[{"product_id":"9a220000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'online', 'delivery', null, 'SOB2'
   ) ->> 'error'),
  'coupon_invalid', 'cupom de outra loja não é aceito'
);

-- ---------------------------------------------------------------
-- 17-18. delivery_coupon_preview devolve o desconto e NÃO consome o limite
-- ---------------------------------------------------------------
select is(
  (private.delivery_coupon_preview(
     'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'BEMVINDO10', 3000
   ) ->> 'discount_cents'),
  '1000', 'preview devolve o desconto do cupom'
);

reset role;

select is(
  (select times_used from public.coupons where code = 'BEMVINDO10'),
  1, 'preview NÃO incrementa times_used (continua 1 do teste 1-5)'
);

-- ---------------------------------------------------------------
-- 19-21. delivery_track devolve prep_time_min + discount_cents + coupon_code
--        Roda como superusuário: o subquery do tracking_token lê
--        delivery_orders (anon não tem select por RLS). O acesso de anon à
--        RPC em si já é coberto em 21_delivery.sql; aqui validamos os campos.
-- ---------------------------------------------------------------
reset role;

select is(
  (private.delivery_track(
     (select tracking_token from public.delivery_orders where customer_phone = '81999990020')
   ) ->> 'prep_time_min'),
  '25', 'delivery_track devolve o tempo de preparo (A1)'
);

select is(
  (private.delivery_track(
     (select tracking_token from public.delivery_orders where customer_phone = '81999990020')
   ) ->> 'discount_cents'),
  '1000', 'delivery_track devolve o desconto do cupom (A2)'
);

select is(
  (private.delivery_track(
     (select tracking_token from public.delivery_orders where customer_phone = '81999990020')
   ) ->> 'coupon_code'),
  'BEMVINDO10', 'delivery_track devolve o código do cupom'
);

-- ---------------------------------------------------------------
-- 22. Pedido SEM cupom: discount_cents = 0, total = subtotal + taxa
-- ---------------------------------------------------------------
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';

select is(
  (private.delivery_create_order(
     'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
     (select id from public.delivery_zones where restaurant_id = 'a2200000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and name = 'Centro'),
     'Cliente Sem Cupom', '81999990029', 'cliente29@teste.local', 'Rua Z, 10', null, null,
     '[{"product_id":"9a220000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     'online', 'delivery', null, null
   ) ->> 'discount_cents'),
  '0', 'pedido sem cupom tem desconto 0'
);

reset role;

select is(
  (select total_cents from public.delivery_orders where customer_phone = '81999990029'),
  3500, 'total sem cupom (3000 + 500 = 3500)'
);

reset role;
select * from finish();
rollback;
