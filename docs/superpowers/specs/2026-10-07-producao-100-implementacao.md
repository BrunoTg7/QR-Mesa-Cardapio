# Produção 100% — Plano de Implementação

Data: 2026-10-07
Status: **aprovado em design (2026-10-07)** — pronto para implementação
Companheiros: `PUBLICACAO.md` (checklist de deploy, **desatualizado — corrigir na Fase 0`),
`2026-10-07-s10-pagamentos-checkout-design.md` (S10), `2026-10-02-roadmap-s1-s7.md` (T6/T7)
Escopo decidido pelo usuário: **tudo, sem restrição** (go-live Fases 0–3; produto Fases 4–6)
Gateway da assinatura decidido: **Mercado Pago Checkout Pro / Preapproval**

---

## Objetivo

Levar o sistema de "código pronto e banco migrado" para **produto em produção operando**:
repo Git + CI, deploy na Vercel com domínio próprio, banco com todas as migrações (S1–S10)
efetivamente aplicadas, edge functions corretamente publicadas, Pix de ponta a ponta,
cobrança real da assinatura dos planos (T7 fechado), testes automatizados, LGPD e operação.

---

## Diagnóstico (estado verificado em 2026-10-07, por leitura da API — não é palpite)

### Confirmado no banco (`sojxypzxtowutyatjbqj`) — migrações JÁ aplicadas

| Migração | Evidência da leitura |
|---|---|
| `01_schema.sql` (tabelas/helpers/RLS) | tabelas respondendo na Data API |
| `02_identidade_publicacao.sql` | coluna `qr_style`/view |
| `03_perfil_publico.sql` | `description, hours, address, phone` na view |
| `05_tema_cardapio.sql` | `theme` na view |
| `07_produto_estoque_horario.sql` | `products.stock_qty`, `products.schedule` |
| `08_cross_sell.sql` | tabela `product_suggestions` |
| `09_nps.sql` | tabela `nps_ratings` |
| `11_seguranca_comanda.sql` | `table_pins`, colunas de `orders`, `security_settings` na view, schema `private` exposto |
| `12_sessao_ociosa.sql` | `restaurant_tables.session_expires_at/session_close_reason` |
| `14_pagamentos_checkout.sql` | `restaurant_payment_configs`, `coupons`, `payment_transactions` + 5 RPCs |

Schema `private` **exposto** (prova: `POST /rest/v1/rpc/__nao_existe__xyz` com
`Accept-Profile: private` responde `PGRST202` apontando para `private.*`, não `PGRST106`).
As 10 RPCs existem e os grants batem com o design: `create_order`, `open/keep/end/release`,
`close_bill` respondem para **anon** (`22P02` com uuid inválido = executaria);
`settle_bill`, `register_payment`, `cancel_open_bill`, `validate_coupon` respondem
`42501 permission denied` para anon e foram concedidas a `authenticated` (`14:1005-1010`) —
**é o esperado** (caixa logado).

### Problemas reais encontrados

1. **Nada publicado**: sem repo Git, sem `.vercel/`, sem CI. `.env` só existe local.
2. **Edge functions publicadas com `verify-jwt` LIGADO**: `pix-charge` e `payments-webhook`
   respondem `sb-error-code: UNAUTHORIZED_NO_AUTH_HEADER` + `sb-gateway-version: 1` (resposta
   do **gateway**, nenhum código-fonte gera esse erro). Consequência: o POST do Mercado Pago e
   o callback OAuth do Pix serão recusados com 401 → **re-deploy com `--no-verify-jwt`**.
3. **Bucket `assets` do Storage não existe**: `GET /storage/v1/bucket/assets` → `404 NoSuchBucket`
   e `GET /storage/v1/bucket` → `[]`. O upload de logo/banner/foto de produto
   (`src/ImageField.tsx` → `uploadRestaurantAsset` em `src/lib/realdata.ts:182`) está quebrado.
   Causa provável: o bloco de STORAGE do `01_schema.sql:632-684` nunca chegou a rodar.
4. **Estado de `04`, `10`, `13` desconhecido** (tabelas ilegíveis por `anon`):
   `trial_ends_at`/`print_settings` em `restaurants` e o job `s9-mesa-ociosa` do `pg_cron`
   precisam de conferência no SQL Editor.
5. **Super admin, publication do realtime de `bills`/`payment_transactions`** — não verificáveis
   por anon; conferir.
6. **`private.payment_secrets` vazia** → Pix dinâmico/MP indisponível até preencher (Pix
   **estático** funciona).

### Pendências de produto (herdadas de `PUBLICACAO.md:156-171`)

Gateway da assinatura dos planos (T7), LGPD (textos de demonstração), testes (nenhum, T6),
CI, WhatsApp API, cupom de fechamento no Caixa + impressão por rede (9100), monitoria.

---

## Fase 0 — Fechar o estado do banco (SQL Editor, ~30 min)

### Diagnóstico (rodar primeiro, somente leitura)

```sql
-- 1. Migrações 04 e 10
select column_name from information_schema.columns
 where table_name = 'restaurants'
   and column_name in ('trial_ends_at', 'print_settings');

-- 2. pg_cron / job do S9 (migração 13)
select jobid, jobname from cron.job where jobname = 's9-mesa-ociosa';

-- 3. Realtime de bills/payment_transactions (parte 8 da migração 14)
select tablename from pg_publication_tables where pubname = 'supabase_realtime';

-- 4. Storage
select id, public from storage.buckets;

-- 5. Super admin
select email from auth.users where raw_app_meta_data ->> 'role' = 'super_admin';
```

### Ações

- [ ] **Storage**: re-rodar o bloco `01_schema.sql:632-684` (bucket `assets` + 4 policies —
      re-run seguro, `on conflict` + `drop policy if exists`). Sem isso upload de imagem
      continua quebrado.
- [ ] Se faltar `trial_ends_at` → rodar `04_trial_assinatura.sql`
      (**antes** de qualquer re-run de view; ela dá os 7 dias de trial e recria o trigger).
- [ ] Se faltar `print_settings` → rodar `10_impressao.sql`.
- [ ] Se não houver job `s9-mesa-ociosa` → habilitar extensão `pg_cron`
      (Database → Extensions) **e** rodar `13_pg_cron.sql` (o `DO` do 12 só agenda com a extensão ativa).
- [ ] Promover o super admin (SQL comentado no rodapé de `01_schema.sql:687-692`).
- [ ] Se `bills`/`payment_transactions` fora da publicação → rodar a parte 8 da
      `14_pagamentos_checkout.sql` (bloco tolerante a erro).
- [ ] **Atualizar `PUBLICACAO.md`**: o checklist `§4` marca `01/03/05/07/08/09/11/12/14` como
      pendentes mas elas já rodaram; os pendentes reais são **01-storage, 04, 10, 13**.

### Verificação

```sql
-- tudo verde:
select id from storage.buckets where id = 'assets';                       -- 1 linha
select column_name from information_schema.columns
 where table_name = 'restaurants' and column_name in ('trial_ends_at', 'print_settings'); -- 2 linhas
select jobname from cron.job where jobname = 's9-mesa-ociosa';            -- 1 linha
```

---

## Fase 1 — Git + CI

- [ ] `git init` + primeiro commit (mensagem no padrão do repo, ex.: `chore: repo inicial`).
- [ ] `.gitignore`: já cobre `.env*` (exceto `.env.example`) e `dist/`; **adicionar**
      `supabase/.temp/` (hoje `linked-project.json` entraria no repo).
- [ ] `.github/workflows/ci.yml`:
  - `pnpm install --frozen-lockfile` (toolchain de `.mise.toml`)
  - `npx tsc --noEmit`
  - `npx oxfmt --check src vite.config.ts index.html`
  - `pnpm build`
- [ ] (opcional) branch protection exigindo o job verde.

### Verificação

- [ ] Push para uma branch abre o workflow **verde**.
- [ ] `git status` limpo; `git ls-files .env` → vazio.

---

## Fase 2 — Deploy Vercel + domínio

- [ ] Subir o repo e importar em vercel.com/new (preset **Vite**, build `pnpm build`,
      output `dist` — `vercel.json` já tem o rewrite SPA `/(.*) → /index.html`).
- [ ] Env vars do projeto:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_PUBLISHABLE_KEY`
  - `SITE_URL=https://<dominio>` (faz o `og:image` sair absoluto — `vite.config.ts`)
  - **Nunca** `service_role`/secret no front.
- [ ] Domínio próprio + TLS (padrão da Vercel).
- [ ] Rodar o checklist pós-deploy de `PUBLICACAO.md:76-88` (título, `robots.txt`,
      `/mesa/4` sem 404, `/cardapio/<slug>`, `/planos`, `/termos`, QR impresso com a URL
      do domínio novo).

### Verificação

- [ ] Aba anônima: `https://<dominio>/mesa/4`, `/cardapio/<slug>/mesa/1`, `/planos`, `/termos`.
- [ ] Imprimir QR (Caixa & mesas → Imprimir) e escanear com celular.
- [ ] Upload de logo/banner de um restaurante real → funciona (depende do bucket da Fase 0).

---

## Fase 3 — Edge functions + Pix real

- [ ] **Re-deploy com `--no-verify-jwt`** (o repo não tem `supabase/config.toml`):

  ```bash
  supabase functions deploy pix-charge --no-verify-jwt
  supabase functions deploy payments-webhook --no-verify-jwt
  supabase functions deploy admin-users            # este mantém verify-jwt (chamado com JWT)
  ```

- [ ] Validar a mudança de comportamento:

  ```bash
  # antes (errado): 401 {"code":"UNAUTHORIZED_NO_AUTH_HEADER"} com sb-gateway-version: 1
  # depois (certo): resposta vinda do próprio código (pix-charge → integration_not_configured
  #                 ou 401 de sessão; payments-webhook → 401 por assinatura ausente)
  curl -i https://<ref>.supabase.co/functions/v1/payments-webhook
  ```

- [ ] Preencher `private.payment_secrets` (`mp_access_token`, `mp_webhook_secret`) — sem
      grant para o front, só service_role/SQL (mesma tabela usada pelo S10).
- [ ] Registrar o endpoint no painel do Mercado Pago:
      `https://<ref>.supabase.co/functions/v1/payments-webhook`.
- [ ] E2E Pix **estático** (PWA → copia-e-cola → status manual do caixa).
- [ ] E2E Pix **dinâmico** (caixa → `pix-charge` → QR MP → pagamento → webhook →
      `settle_bill` → realtime "Pagamento confirmado" no PWA/caixa).

### Verificação

- [ ] `curl -i .../functions/v1/pix-charge` **não** devolve mais `UNAUTHORIZED_NO_AUTH_HEADER`.
- [ ] Pagamento de teste real (valor mínimo) confirma sozinho, sem clicar "Atualizar".

---

## Fase 4 — Assinatura dos planos via Mercado Pago Checkout Pro (T7)

Modelo: **Preapproval** (recorrência mensal). `restaurants.status` passa a ser atualizado por
webhook, não manualmente. Nenhum campo de cartão toca o nosso backend (D8 mantido).

1. [ ] **Migração `15_plano_checkout.sql`** (idempotente, ordem após `14`):
   - tabela `subscription_payments` (`restaurant_id`, `mp_preapproval_id`,
     `mp_payment_id` único, `plan`, `amount`, `status`, `period_start/period_end`, `created_at`)
   - RLS: select para dono/gerente (Manager mostra "assinatura ativa até X"),
     escrita **só** `service_role`
   - RPC `private.register_plan_payment` (molde `private.register_payment`, `14:831`):
     idempotência por `mp_payment_id` + atualiza `restaurants.status`/`plan`
   - realtime + grants (mesmo padrão da parte 8 da 14)
2. [ ] **Edge function `plans-checkout`** (`--no-verify-jwt` para o retorno do navegador):
   - cria a preapproval no MP lendo `mp_access_token` de `private.payment_secrets`
   - exige papel dono → reaproveitar `requireStaff` de `functions/pix-charge/index.ts:58`
   - `back_url` = `${SITE_URL}/planos?status=...`
3. [ ] **Edge function `plans-webhook`** (`--no-verify-jwt`): valida `x-signature` com
   `mp_webhook_secret` (HMAC reaproveitado de `functions/payments-webhook/index.ts:70`),
   consulta estado autoritativo na API do MP e chama `register_plan_payment`.
4. [ ] **Front**:
   - `/planos` ganha botão **"Assinar"** → `supabase.functions.invoke("plans-checkout")`
     → redirect → retorno com `?status=`
   - `PlanLimitModal.tsx` e `SubscriptionGate.tsx` já apontam para `/planos` (D10/D16 — não mudar)
   - `subscriptionState()` (`src/lib/subscription.ts:25`) já cobre
     `ativo/trial/vencido/suspenso/desconhecido` — não comparar `status` na mão em mais lugar nenhum
5. [ ] E2E: assinar → `status='ativo'` → limite de mesas libera → cancelar no MP →
   webhook → `suspenso` → `SubscriptionGate` bloqueia.

### Verificação

- [ ] `npx tsc --noEmit` + `pnpm build` + `pnpm format` verdes.
- [ ] Fluxo real com cartão de teste do MP (homologação) do começo ao fim.
- [ ] `payment_secrets` e `subscription_payments` ilegíveis pelo anon (42501).

---

## Fase 5 — Testes + LGPD

- [ ] **Vitest** (decisão de projeto T6 — registrar no roadmap ao introduzir):
  - `src/lib/subscription.ts` (estados + trial), `src/lib/schedule.ts` (janelas),
    `src/lib/pix.ts` (EMV/CRC16), `src/lib/security.ts` (raio/limiar),
    `src/lib/theme.ts` (normalize), regras de preço/cupom/cross-sell
  - scripts: `"test": "vitest run"`, `"typecheck": "tsc --noEmit"`; rodar os dois no CI
- [ ] **LGPD**:
  - textos jurídicos reais em `/termos` e `/privacidade` (`src/PublicSite.tsx`) — hoje são demo
  - política de cookies: o app usa só `localStorage`/`sessionStorage` de terceiros = nenhum
  - canal de contato/exclusão de dados (nome/telefone do cliente da comanda)
  - dado de sessão da mesa já expira (S9) — documentar
- [ ] (opcional) Dependabot + Sentry.

### Verificação

- [ ] CI roda `test` + `typecheck` + `build` e está verde.
- [ ] Textos publicados no ar e linkados no rodapé.

---

## Fase 6 — Operação

- [ ] **WhatsApp Business Cloud API**: substituir o link manual de
      `src/Operations.tsx:443` ("Avisar no WhatsApp") por envio automático de "pedido pronto"
      (edge function + template aprovado; exige Meta Business verificado).
- [ ] **Impressão**: cupom de fechamento no Caixa (hoje só comanda de preparo) e, se valer a
      pena, impressão por rede porta 9100 (fora do alcance do navegador — exigiria bridge
      local; decidir descartar ou não).
- [ ] **Monitoria**: uptime check do domínio + alerta de erro das edge functions
      (Dashboard → Functions → Logs).
- [ ] Imagens: upload já implementado — `public/images/` continua como fallback do demo.

---

## Riscos e ordens de deploy que não podem ser quebradas

| Regra | Por quê |
|---|---|
| S8: front → expor schema `private` → migração `11` | a `11` revoga o INSERT direto de `orders`; `private` fora do expose = QR sem conseguir pedir |
| S9: migração `12` → toggle das 2 RPCs → pg_cron → front | inverso do S8 (o `fetchTables` novo cairia no fallback e desligaria o gate) |
| Re-rodar a `11` → re-rodar a `12` em seguida | a `12` recria `open/release/create_order` com as correções |
| Nunca publicar `service_role`/secret no front | só `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` |
| `pix-charge`/`payments-webhook` sempre com `--no-verify-jwt` | callback OAuth e POST do gateway não trazem JWT (a autorização é interna) |

---

## Checklist final de aceite (produto em produção)

- [ ] Repo Git com CI verde; `.env` fora do versionamento
- [ ] Site no domínio próprio, TLS, `og:image` absoluto, `/mesa/*` e `/cardapio/*` sem 404
- [ ] Storage `assets` existindo e upload de imagem funcionando
- [ ] Migrações `01…15` todas aplicadas (script da Fase 0 100% verde)
- [ ] Edge functions respondem pelo código (não pelo gateway) com `--no-verify-jwt`
- [ ] Pix estático **e** dinâmico confirmados com pagamento real de teste
- [ ] Webhook do MP registrado e `payment_secrets` preenchida
- [ ] Assinatura dos planos cobrindo de verdade (Checkout Pro) e gate reagindo à expiração
- [ ] Testes no CI + `tsc` + `format` + `build` verdes
- [ ] Termos/privacidade reais publicados
- [ ] Smoke manual completo: pedido por QR → PIN → ociosidade → KDS → fecho → Pix →
      cupom → impressão → NPS → trial/assinatura
