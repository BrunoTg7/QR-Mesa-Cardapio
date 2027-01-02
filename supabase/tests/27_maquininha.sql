-- 27_maquininha.sql - integração de cartão na maquininha (migração 48).
--
-- O que valida:
--   1-3.  config da maquininha: dono salva, valor persiste, provider inválido
--         é recusado pelo CHECK;
--   4.    trigger continua criando a mesa técnica do balcão;
--   5-8.  fluxo pendente: pedido de balcão + close_bill(pending) em cartão →
--         conta aberta + transação pending (o settle só vem do provedor);
--   9.    integration aceita os provedores de maquininha;
--   10.   card_charges aceita a cobrança rastreada (service_role/superuser);
--   11-12. RLS: membro não lê card_charges nem private.card_secrets (deny);
--   13-16. card_charge_release libera o balcão: conta/pedido/transação
--          cancelados (o próximo counter_sale não esbarra em busy);
--   17-18. cobrança de MESA não libera nada (conta fica aberta pro caixa
--          decidir reenviar ou outro método);
--   19.   card_device_serials persiste como array.
begin;
create extension if not exists pgtap;

select plan(19);

-- ---------------------------------------------------------------
-- Seed (superusuário)
-- ---------------------------------------------------------------
insert into auth.users (id, email) values
  ('d2700000-0000-4000-8000-000000000001', 'dono27@teste.local'),
  ('d2700000-0000-4000-8000-000000000002', 'caixa27@teste.local');

insert into public.restaurants (id, owner_id, name, slug, plan) values
  ('a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2700000-0000-4000-8000-000000000001',
   'Loja Maquininha 27', 'teste-maquininha-27', 'profissional');

insert into public.restaurant_members (restaurant_id, user_id, role) values
  ('a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2700000-0000-4000-8000-000000000001', 'dono'),
  ('a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'd2700000-0000-4000-8000-000000000002', 'caixa');

insert into public.restaurant_tables (id, restaurant_id, number, active) values
  ('7a270000-0000-4000-8000-000000000001', 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 1, true);

insert into public.categories (id, restaurant_id, name) values
  ('ca270000-0000-4000-8000-00000000000a', 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Bebidas');

insert into public.products (id, restaurant_id, category_id, name, price, available) values
  ('9a270000-0000-4000-8000-00000000000a', 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
   'ca270000-0000-4000-8000-00000000000a', 'Água 500ml', 10.00, true);

-- ---------------------------------------------------------------
-- 1-3. Config da maquininha (dono/gerente via RLS)
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d2700000-0000-4000-8000-000000000001","role":"authenticated"}';

select lives_ok(
  $$insert into public.restaurant_payment_configs
       (restaurant_id, card_provider, card_terminal_id)
    values ('a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'mercadopago_point', 'NEWLAND_N950__SBX0000001')
    on conflict (restaurant_id) do update
      set card_provider   = excluded.card_provider,
          card_terminal_id = excluded.card_terminal_id$$,
  'dono salva a configuração da maquininha (migração 48)'
);

select is(
  (select card_provider from public.restaurant_payment_configs
    where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  'mercadopago_point',
  'provedor da maquininha persiste'
);

select throws_ok(
  $$update public.restaurant_payment_configs
      set card_provider = 'banana'
    where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$$,
  '23514',
  null,
  'provedor de maquininha fora da lista é recusado'
);

-- ---------------------------------------------------------------
-- 4. Mesa técnica existe (trigger da 47)
-- ---------------------------------------------------------------
select is(
  (select count(*) from public.restaurant_tables
    where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and is_counter),
  1::bigint,
  'mesa técnica do balcão existe para a maquininha'
);

-- ---------------------------------------------------------------
-- 5-8. Fluxo pendente do cartão (pedido + close_bill pending)
-- ---------------------------------------------------------------
select is(
  (private.create_order(
     (select id from public.restaurant_tables
       where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and is_counter),
     'Balcão', null,
     '[{"product_id":"9a270000-0000-4000-8000-00000000000a","quantity":1}]'::jsonb,
     null, false, null) ->> 'ok'),
  'true',
  'pedido do balcão criado para a cobrança de cartão'
);

select is(
  (private.close_bill(
     (select id from public.restaurant_tables
       where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and is_counter),
     'mesa', null, false, 0, 0, null,
     'credit_card', null, null, null, 'pending', null) ->> 'ok'),
  'true',
  'close_bill pendente aceita cartão na maquininha'
);

select is(
  (select status from public.bills
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                         and is_counter)),
  'aberta',
  'conta de maquininha nasce aberta (quitação é do provedor)'
);

select is(
  (select count(*) from public.payment_transactions pt
     join public.bills b on b.id = pt.bill_id
    where b.table_id = (select id from public.restaurant_tables
                         where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                           and is_counter)
      and pt.status = 'pending'
      and pt.method = 'credit_card'),
  1::bigint,
  'transação pendente registrada para a maquininha'
);

-- ---------------------------------------------------------------
-- 9-10. integration + card_charges (superusuário/service_role)
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

select lives_ok(
  $$update public.payment_transactions
      set integration = 'mercadopago_point'
    where method = 'credit_card' and status = 'pending'$$,
  'integration aceita o provedor de maquininha'
);

select lives_ok(
  $$insert into public.card_charges
       (restaurant_id, bill_id, provider, order_id, mode, amount, method, status, expires_at)
    values ('a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            (select id from public.bills
              where table_id = (select id from public.restaurant_tables
                                 where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                                   and is_counter)),
            'mercadopago_point', 'ORD27', 'counter', 10.00, 'credit_card', 'created',
            now() + interval '5 min')$$,
  'card_charges registra a cobrança na maquininha'
);

-- ---------------------------------------------------------------
-- 11-12. RLS: deny por padrão para o papel autenticado
-- ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to
  '{"sub":"d2700000-0000-4000-8000-000000000002","role":"authenticated"}';

select throws_ok(
  $$select count(*) from public.card_charges
     where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$$,
  '42501',
  null,
  'membro não lê card_charges direto (estado vem pela edge function)'
);

select throws_ok(
  $$select pagarme_secret_key from private.card_secrets
     where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'$$,
  '42501',
  null,
  'segredo da maquininha nunca é lido pelo papel autenticado'
);

-- ---------------------------------------------------------------
-- 13-16. Liberação do balcão em cobrança terminal falha
-- ---------------------------------------------------------------
reset role;
set local request.jwt.claims to '';

select is(
  (private.card_charge_release(
     (select id from public.card_charges where order_id = 'ORD27')) ->> 'released'),
  'true',
  'card_charge_release libera a mesa técnica do balcão'
);

select is(
  (select status from public.bills
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                         and is_counter)),
  'cancelled',
  'conta do balcão cancelada na liberação'
);

select is(
  (select status from public.orders
    where table_id = (select id from public.restaurant_tables
                       where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                         and is_counter)),
  'cancelled',
  'pedido do balcão cancelado na liberação'
);

select is(
  (select status from public.payment_transactions
    where method = 'credit_card'),
  'cancelled',
  'transação pendente cancelada na liberação'
);

-- ---------------------------------------------------------------
-- 17-18. Cobrança de mesa NÃO libera nada
-- ---------------------------------------------------------------
select lives_ok(
  $$insert into public.card_charges
       (restaurant_id, bill_id, provider, order_id, mode, amount, method, status)
    values ('a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            (select id from public.bills
              where table_id = (select id from public.restaurant_tables
                                 where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
                                   and is_counter)),
            'mercadopago_point', 'ORD27-T', 'table', 10.00, 'credit_card', 'created')$$,
  'cobrança de mesa registrada'
);

select is(
  (private.card_charge_release(
     (select id from public.card_charges where order_id = 'ORD27-T')) ->> 'released'),
  'false',
  'cobrança de mesa não cancela conta/pedido (caixa decide o próximo passo)'
);

-- ---------------------------------------------------------------
-- 19. Serials do Pagar.me persistem como array
-- ---------------------------------------------------------------
select is(
  (select card_device_serials::text from public.restaurant_payment_configs
    where restaurant_id = 'a2700000-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  '{}',
  'card_device_serials persiste (default array vazio)'
);

select * from finish();
rollback;
