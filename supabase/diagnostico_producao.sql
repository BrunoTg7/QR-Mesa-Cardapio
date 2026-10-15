-- =============================================================
-- QR Mesa Cardapio - diagnostico_producao.sql
-- Execute no Supabase Dashboard > SQL Editor > New query > Run
-- SOMENTE LEITURA (nenhum INSERT/UPDATE/CREATE). Rodar antes da publicacao
-- e colar a saida ao lado de cada bloco para conferir o que falta.
--
-- Contexto: em 2026-10-07 a leitura da Data API ja confirmou que as migracoes
-- 01, 02, 03, 05, 07, 08, 09, 11, 12 e 14 ESTAO aplicadas. Os unicos pendentes
-- reais (ou de estado desconhecido) sao: 01-storage (ver fix_storage_assets.sql),
-- 04_trial, 10_impressao e 13_pg_cron.
-- =============================================================

-- ------------------------------------------------------------
-- 1. Migrações 04 e 10 — colunas em restaurants
--    ESPERADO: 2 linhas (trial_ends_at, print_settings).
--    0 linhas -> rode 04_trial_assinatura.sql e 10_impressao.sql
--    (nesta ordem; o 04 precisa rodar antes porque o predicado da view
--    restaurants_public so inclui o trial se a coluna existir).
-- ------------------------------------------------------------
select column_name
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'restaurants'
   and column_name in ('trial_ends_at', 'print_settings')
 order by column_name;

-- ------------------------------------------------------------
-- 2. Migração 13 — extensão pg_cron + job do S9 (mesa ociosa)
--    ESPERADO (job): 1 linha com jobname = 's9-mesa-ociosa'.
--    0 linhas -> habilite a extensao pg_cron em Database > Extensions
--    e rode 13_pg_cron.sql (sem o job, so o aparelho fecha a mesa ociosa).
-- ------------------------------------------------------------
select extname, extversion
  from pg_extension
 where extname = 'pg_cron';

select jobid, schedule, command
  from cron.job
 where jobname = 's9-mesa-ociosa';

-- ------------------------------------------------------------
-- 3. Realtime — publicação supabase_realtime (parte 8 da migração 14)
--    ESPERADO: bills e payment_transactions na lista (junto de
--    orders/products/restaurant_tables/categories).
--    Sem elas o PWA/caixa nao recebem "Pagamento confirmado" automaticamente
--    (o botao Atualizar continua funcionando).
-- ------------------------------------------------------------
select p.pubname, t.schemaname, t.tablename
  from pg_publication p
  left join pg_publication_tables t on t.pubname = p.pubname
 where p.pubname = 'supabase_realtime'
 order by t.schemaname, t.tablename;

-- ------------------------------------------------------------
-- 4. Storage — bucket "assets" (fix_storage_assets.sql)
--    ESPERADO: 1 linha (assets, public = true).
--    0 linhas -> rode fix_storage_assets.sql.
--    NAO rode o 01_schema.sql inteiro: ele recriaria private.handle_new_user()
--    na versao base e reverteria as melhorias do 02 e do 04.
-- ------------------------------------------------------------
select id, public, file_size_limit
  from storage.buckets
 where id = 'assets';

-- ------------------------------------------------------------
-- 5. Super admin — setup unico (rodape do 01_schema.sql)
--    ESPERADO: exatamente 1 linha com o seu e-mail.
--    0 linhas -> rode o SQL de promocao comentado no rodape do 01_schema.sql
--    (a rota /admin/login exige app_metadata.role = 'super_admin').
-- ------------------------------------------------------------
select email, created_at
  from auth.users
 where raw_app_meta_data ->> 'role' = 'super_admin';

-- ------------------------------------------------------------
-- 6. RPCs do schema private — exposicao (migrações 11, 12, 14 e 15)
--    ESPERADO: as 11 funcoes dos S8/S9/S10 na lista. Qualquer ausente = falta
--    expor a funcao em Settings > API > Functions (criar a funcao nao a
--    expoe - e o toggle manual) ou re-rodar a migracao correspondente.
--    `register_plan_payment` so aparece DEPOIS de rodar 15_plano_checkout.sql.
--    Atencao: se re-rodar a 11_seguranca_comanda.sql, re-ride a
--    12_sessao_ociosa.sql em seguida (a 12 corrige create_order/open/release).
-- ------------------------------------------------------------
select p.proname, pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'private'
   and p.proname in (
     'create_order', 'open_table_session', 'keep_table_session',
     'end_table_session', 'release_table_session', 'verify_table_pin',
     'close_bill', 'register_payment', 'settle_bill',
     'cancel_open_bill', 'validate_coupon', 'register_plan_payment'
   )
 order by p.proname;

-- ------------------------------------------------------------
-- 7. Grants das RPCs — quem pode chamar cada uma (migração 14)
--    ESPERADO: close_bill/create_order/open/keep/end/release para anon
--    (cliente do QR) e settle_bill/register_payment/cancel_open_bill/
--    validate_coupon para authenticated (caixa logado). Nada para anon
--    nas quatro ultimas - e de proposito (S10 D7).
--    service_role sempre aparece: ele herda tudo (bypassa RLS e grants).
-- ------------------------------------------------------------
select p.proname,
       coalesce(
         string_agg(distinct coalesce(r.rolname, 'PUBLIC'), ', ' order by coalesce(r.rolname, 'PUBLIC')),
         '(nenhum)'
       ) as pode_chamar
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  left join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as a on true
  left join pg_roles r on r.oid = a.grantee
 where n.nspname = 'private'
   and p.proname in (
     'create_order', 'open_table_session', 'keep_table_session',
     'end_table_session', 'release_table_session', 'verify_table_pin',
     'close_bill', 'register_payment', 'settle_bill',
     'cancel_open_bill', 'validate_coupon', 'register_plan_payment'
   )
 group by p.proname, p.oid
 order by p.proname;

-- ------------------------------------------------------------
-- 8. Segredos do gateway (S10 D8) — PIX dinamico/MP so funciona com eles
--    ESPERADO depois da configuracao: mp_access_token e mp_webhook_secret
--    preenchidos. Vazio = so Pix Estatico funciona (que e o comportamento
--    atual por design - a UI cai em "indisponivel" sem travar nada).
--    ATENCAO: rode SELECT sem mostrar a saida em lugar nenhum (e segredo).
-- ------------------------------------------------------------
select
  mp_access_token   is not null as tem_mp_access_token,
  mp_webhook_secret is not null as tem_mp_webhook_secret,
  itau_client_id    is not null as tem_itau,
  inter_client_id   is not null as tem_inter
from private.payment_secrets;

-- Fim do diagnostico_producao.sql.
