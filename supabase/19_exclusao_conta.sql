-- 19. LGPD — exclusão de conta em cascata (auditoria 2026-10-29, item D-4)
--
-- Problema: products.category_id, orders.table_id, bills.table_id,
-- payment_transactions.table_id e bill_orders.order_id são ON DELETE
-- RESTRICT. A proteção é correta no caso isolado (não deixar excluir uma
-- categoria com produtos nem uma mesa com histórico), mas BLOQUEIA a exclusão
-- completa de um restaurante: o cascade apaga a loja, suas categorias e mesas,
-- e o RESTRICT falha no meio do caminho quando um filho ainda referencia o pai.
--
-- Solução: trocar para ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED. A
-- checagem migra para o COMMIT:
--   • delete completo da loja (tudo em cascata na mesma transação) → passa;
--   • delete ISOLADO de categoria com produtos ou mesa com pedidos → continua
--     recusado (o app não transaciona multiplas deleções, então o erro chega
--     igual ao usuário) — a proteção original permanece.
--
-- Idempotente: reexecutar descobre a constraint atual pelo catálogo (pg_constraint)
-- e recria com a definição nova.

do $$
declare
  con text;
begin
  select conname into con from pg_constraint
   where conrelid = 'public.products'::regclass
     and confrelid = 'public.categories'::regclass
     and contype = 'f';
  if con is not null then
    execute format('alter table public.products drop constraint %I', con);
  end if;
end $$;
alter table public.products
  add constraint products_category_id_fkey
  foreign key (category_id) references public.categories (id)
  on delete no action deferrable initially deferred;

do $$
declare
  con text;
begin
  select conname into con from pg_constraint
   where conrelid = 'public.orders'::regclass
     and confrelid = 'public.restaurant_tables'::regclass
     and contype = 'f';
  if con is not null then
    execute format('alter table public.orders drop constraint %I', con);
  end if;
end $$;
alter table public.orders
  add constraint orders_table_id_fkey
  foreign key (table_id) references public.restaurant_tables (id)
  on delete no action deferrable initially deferred;

do $$
declare
  con text;
begin
  select conname into con from pg_constraint
   where conrelid = 'public.bills'::regclass
     and confrelid = 'public.restaurant_tables'::regclass
     and contype = 'f';
  if con is not null then
    execute format('alter table public.bills drop constraint %I', con);
  end if;
end $$;
alter table public.bills
  add constraint bills_table_id_fkey
  foreign key (table_id) references public.restaurant_tables (id)
  on delete no action deferrable initially deferred;

do $$
declare
  con text;
begin
  select conname into con from pg_constraint
   where conrelid = 'public.payment_transactions'::regclass
     and confrelid = 'public.restaurant_tables'::regclass
     and contype = 'f';
  if con is not null then
    execute format('alter table public.payment_transactions drop constraint %I', con);
  end if;
end $$;
alter table public.payment_transactions
  add constraint payment_transactions_table_id_fkey
  foreign key (table_id) references public.restaurant_tables (id)
  on delete no action deferrable initially deferred;

do $$
declare
  con text;
begin
  select conname into con from pg_constraint
   where conrelid = 'public.bill_orders'::regclass
     and confrelid = 'public.orders'::regclass
     and contype = 'f';
  if con is not null then
    execute format('alter table public.bill_orders drop constraint %I', con);
  end if;
end $$;
alter table public.bill_orders
  add constraint bill_orders_order_id_fkey
  foreign key (order_id) references public.orders (id)
  on delete no action deferrable initially deferred;
