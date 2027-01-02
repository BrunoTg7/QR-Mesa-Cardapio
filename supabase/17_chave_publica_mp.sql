-- 17_chave_publica_mp.sql - checkout transparente (2026-10-23).
--
-- A public key do Mercado Pago entra no browser (SDK do form de cartão),
-- mas segue a MESMA regra do access token (14/15): nada no .env - mora em
-- private.platform_secrets e é entregue pelo plans-checkout (verify-jwt).
-- Linha única (id = true): trocar teste <-> produção = um UPDATE:
--
--   update private.platform_secrets
--      set mp_public_key = 'TEST-...'
--    where id = true;

alter table private.platform_secrets
  add column if not exists mp_public_key text;

comment on column private.platform_secrets.mp_public_key is
  'Public key do app do Mercado Pago (SDK do checkout transparente; TEST- em homologacao, APP_USR em producao)';
