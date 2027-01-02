-- supabase/26_exclusao_conta_lgpd.sql
-- ============================================================
-- Fase 0 - item 2 aprovado pelo dono (2026-12-05): exclusão de conta
-- com LOJA ANONIMIZADA e FINANCEIRO RETIDO (FASE0.md §3, desenho
-- aprovado). A migração 25 cobre a segurança; esta cobre o fluxo LGPD.
--
-- O que muda:
--   1. `restaurants.deleted_at` + status 'excluido' → o TÚMULO: identidade
--      zerada, some das views públicas e da RLS (só super admin enxerga);
--   2. `private.retention_policy` → prazo de retenção CONFIGURÁVEL
--      (default 1825 dias = 5 anos; aguarda validação jurídica - dono
--      altera no SQL Editor);
--   3. RPC `private.close_restaurant_account` → o apagado server-side:
--      409 `has_team` (equipe) e 409 `subscription_active` (assinatura
--      ativa) ANTES de mexer em qualquer coisa; depois anonimiza a loja,
--      apaga o operacional e RETÉM o financeiro anonimizado - inclusive
--      texto livre (obs. do pedido, pagador, BR Code, caixa), varredura
--      de dado pessoal pedida pelo dono em 06/12/2026;
--   4. `private.purge_expired_accounts` + job pg_cron → no fim do prazo,
--      apaga de verdade (cascade leva o financeiro retido);
--   5. RLS: túmulo invisível para dono/equipe; dono não tem mais DELETE
--      direto em `restaurants` - exclusão é SEMPRE pela RPC (senão o
--      cascade levava o histórico financeiro que a retenção protege).
--
-- A edge `account-delete` (v2) chama a RPC com o JWT do DONO, purga o
-- storage e só então apaga o auth user (cascade: profiles, membros).
--
-- Compatível com o front atual: nenhuma coluna nova é selecionada por
-- ele, o botão "EXCLUIR" do Settings já existe e o 409 volta como texto
-- pt-BR (Settings.tsx exibe `error` direto).
--
-- Reversão: restaurar policies 01:324-351, drop da coluna/constraint
-- (cuidado: status 'excluido' em linhas existentes), drop das funções,
-- drop de private.retention_policy, drop do job lgpd-purga-contas.
-- ============================================================

-- ------------------------------------------------------------
-- 1. COLUNA DO TÚMULO + STATUS 'excluido'
--    As views públicas filtram status in ('ativo','teste') → o túmulo
--    some do cardápio e do sitemap sem tocar em view nenhuma.
--    'excluido' não passa por subscriptionState como ativo/trial
--    (vira 'desconhecido' → "Sem plano"), mas ninguém consegue logar
--    numa loja sem membro, então isso é só fail-safe.
-- ------------------------------------------------------------
alter table public.restaurants
  add column if not exists deleted_at timestamptz;

-- Dropa QUALQUER check de status (o nome padrão é restaurants_status_check,
-- mas varre por segurança para não deixar o check antigo por baixo) e cria
-- o novo com o valor 'excluido'.
do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select conname
      from pg_constraint
     where conrelid = 'public.restaurants'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.restaurants drop constraint %I', v_constraint);
  end loop;
end $$;

alter table public.restaurants
  add constraint restaurants_status_check
  check (status in ('ativo', 'teste', 'inadimplente', 'excluido'));

create index if not exists idx_restaurants_deleted_at
  on public.restaurants (deleted_at)
  where deleted_at is not null;

-- ------------------------------------------------------------
-- 2. POLÍTICA DE RETENÇÃO (configurável - validação jurídica pendente)
--    Linha única; sem grant para anon/authenticated/service_role: só
--    postgres (pg_cron, RPC definer) e o dono no SQL Editor mexem.
-- ------------------------------------------------------------
create table if not exists private.retention_policy (
  id                      boolean primary key default true,
  financial_retention_days int not null default 1825
    check (financial_retention_days between 30 and 3650),
  updated_at              timestamptz not null default now()
);

insert into private.retention_policy (id) values (true)
on conflict (id) do nothing;

revoke all on private.retention_policy from public, anon, authenticated, service_role;

-- ------------------------------------------------------------
-- 3. RPC - EXCLUSÃO SERVER-SIDE DA LOJA
--    SECURITY DEFINER (owner postgres: passa por RLS e pelo trigger da
--    25, que só trava sessão authenticated). Autorização conferida AQUI:
--      * caller precisa ser o dono (owner_id = auth.uid());
--      * `has_team`          → 409 (não apagamos dado de terceiros);
--      * `subscription_active` → 409 (a edge cancela no MP antes e só
--        insiste aqui depois do cancelamento confirmado);
--      * já excluída         → ok idempotente (retry após falha da edge).
--    Retenção: pedidos, contas, transações, caixa e pagamentos da
--    assinatura ficam ligados ao túmulo, com dado pessoal de cliente
--    removido; o resto some na hora.
-- ------------------------------------------------------------
create or replace function private.close_restaurant_account(p_restaurant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_rest public.restaurants%rowtype;
  v_team int;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  select * into v_rest from public.restaurants where id = p_restaurant_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if v_rest.owner_id is distinct from v_uid then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if v_rest.deleted_at is not null then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  select count(*) into v_team
    from public.restaurant_members
   where restaurant_id = p_restaurant_id
     and user_id <> v_uid;
  if v_team > 0 then
    return jsonb_build_object('ok', false, 'error', 'has_team');
  end if;

  if v_rest.status = 'ativo' then
    return jsonb_build_object('ok', false, 'error', 'subscription_active');
  end if;

  -- 3.1 dado pessoal do dono some já aqui (o auth user é apagado pela
  --     edge depois; se falhar, o diretório já está anônimo)
  update public.profiles
     set name = 'Conta excluída',
         email = null
   where id = v_uid;

  -- 3.2 identidade da loja vira TÚMULO
  update public.restaurants
     set name         = 'Restaurante excluído',
         slug         = 'excluido-' || left(replace(id::text, '-', ''), 12),
         city         = null,
         address      = '',
         phone        = '',
         description  = '',
         hours        = '',
         logo_url     = '',
         banner_url   = '',
         theme_color  = '#1e4433',
         theme        = null,
         qr_style     = null,
         security_settings =
           '{"requireGps": false, "latitude": null, "longitude": null,
             "maxDistanceMeters": 100, "highValueThreshold": 150}'::jsonb,
         published    = false,
         status       = 'excluido',
         deleted_at   = now()
   where id = p_restaurant_id;

  -- 3.3 operacional: some (cardápio, adicionais, sugestões, NPS, cupons,
  --     configuração de pagamento e os TOKENS da loja em payment_secrets)
  delete from public.table_pins
   where table_id in (select id from public.restaurant_tables
                       where restaurant_id = p_restaurant_id);
  delete from public.nps_ratings     where restaurant_id = p_restaurant_id;
  delete from public.coupons         where restaurant_id = p_restaurant_id;
  delete from private.payment_secrets where restaurant_id = p_restaurant_id;
  delete from public.restaurant_payment_configs
   where restaurant_id = p_restaurant_id;
  delete from public.product_suggestions where restaurant_id = p_restaurant_id;
  delete from public.product_extras  where restaurant_id = p_restaurant_id;
  delete from public.products        where restaurant_id = p_restaurant_id;
  delete from public.categories      where restaurant_id = p_restaurant_id;

  -- 3.4 mesas ficam como ESTRUTURA (orders/bills/payment_transactions
  --     retidos apontam para elas - a FK não deixa apagar), mas morrem:
  --     sem mesa ativa, sem sessão e QR girado (QR impresso para de
  --     funcionar; slug novo já derruba o link antigo também)
  update public.restaurant_tables
     set active              = false,
         qr_secret           = gen_random_uuid(),
         session_active      = false,
         session_opened_by   = '',
         session_opened_at   = null,
         session_expires_at  = null,
         session_close_reason = null
   where restaurant_id = p_restaurant_id;

  -- 3.5 FINANCEIRO RETIDO e anonimizado (prazo em private.retention_policy;
  --     created_by/closed_by viram null sozinhos quando o auth user for
  --     apagado - FK on delete set null). Varredura de dado pessoal além
  --     de nome/telefone (pedido do dono em 06/12/2026): texto livre do
  --     cliente, pagador, BR Code do Pix e texto do caixa também morrem.
  update public.orders
     set customer_name  = 'Cliente',
         customer_phone = null
   where restaurant_id = p_restaurant_id;

  -- observações de texto livre do cliente no pedido
  update public.order_items
     set note = ''
   where order_id in (select id from public.orders
                       where restaurant_id = p_restaurant_id);

  update public.bills
     set customer_name = null
   where restaurant_id = p_restaurant_id;

  -- pagador (scope 'pessoa') e BR Code/QR do Pix: o payload embute o
  -- merchant name do titular da conta - a prova da transação é
  -- external_id + valores, não o QR
  update public.payment_transactions
     set customer_name = null,
         qr_payload    = null,
         qr_image      = null
   where restaurant_id = p_restaurant_id;

  -- caixa: observações da sessão e motivo de sangria/suprimento
  update public.cash_sessions
     set notes = null
   where restaurant_id = p_restaurant_id;

  update public.cash_movements
     set reason = ''
   where restaurant_id = p_restaurant_id;

  return jsonb_build_object('ok', true, 'restaurantId', p_restaurant_id);
end;
$$;

revoke all on function private.close_restaurant_account(uuid)
  from public, anon, authenticated;
grant execute on function private.close_restaurant_account(uuid) to authenticated;

-- ------------------------------------------------------------
-- 4. PURGA NO FIM DO PRAZO (pg_cron, diário)
--    Só linhas com deleted_at vencido; o cascade leva o financeiro
--    retido. Prazo lido da retention_policy a cada execução - mudou o
--    número, muda a purga sem redeploy.
-- ------------------------------------------------------------
create or replace function private.purge_expired_accounts()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_days int;
begin
  select financial_retention_days into v_days
    from private.retention_policy
   where id;

  if v_days is null or v_days < 30 then
    return;
  end if;

  delete from public.restaurants
   where deleted_at is not null
     and deleted_at < now() - make_interval(days => v_days);
end;
$$;

revoke all on function private.purge_expired_accounts()
  from public, anon, authenticated, service_role;

do $$
begin
  begin
    perform cron.unschedule('lgpd-purga-contas');
  exception when others then
    null;
  end;

  perform cron.schedule('lgpd-purga-contas', '41 4 * * *',
    $job$ select private.purge_expired_accounts() $job$);

  raise notice 'job lgpd-purga-contas agendado';
exception when others then
  raise notice 'pg_cron indisponivel (%): purga roda manual', sqlerrm;
end $$;

-- ------------------------------------------------------------
-- 5. RLS DO TÚMULO
--    select: dono/equipe não enxergam a loja excluída (o auth user vai
--    embora em seguida; se a edge falhar, o resto já está anônimo);
--    super admin segue enxergando (suporte/auditoria).
--    delete: a política do dono (01:348) some - apagar loja direto era
--    cascade no histórico financeiro; agora é sempre pela RPC acima.
--    update: dono não mexe em túmulo (nem apaga deleted_at).
-- ------------------------------------------------------------
drop policy if exists restaurants_select on public.restaurants;
create policy restaurants_select on public.restaurants
  for select to authenticated
  using (
    (deleted_at is null and (owner_id = auth.uid() or private.is_member(id)))
    or private.is_super_admin()
  );

drop policy if exists restaurants_delete on public.restaurants;

drop policy if exists restaurants_update on public.restaurants;
create policy restaurants_update on public.restaurants
  for update to authenticated
  using (
    (deleted_at is null
     and (owner_id = auth.uid() or private.is_member(id, array['dono', 'gerente'])))
    or private.is_super_admin()
  )
  with check (
    (deleted_at is null
     and (owner_id = auth.uid() or private.is_member(id, array['dono', 'gerente'])))
    or private.is_super_admin()
  );

-- Fim da 26_exclusao_conta_lgpd.sql.
