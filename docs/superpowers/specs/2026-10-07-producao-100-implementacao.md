# Produção 100% — Plano de Implementação

Data: 2026-10-07
Status: **aprovado em design (2026-10-07)** — pronto para implementação
Companheiros: `PUBLICACAO.md` (checklist de deploy, **desatualizado — corrigir na Fase 0`),
`2026-10-07-s10-pagamentos-checkout-design.md` (S10), `2026-10-02-roadmap-s1-s7.md` (T6/T7)
Escopo decidido pelo usuário: **tudo, sem restrição** (go-live Fases 0–3; produto Fases 4–6)
Gateway da assinatura decidido: **Mercado Pago Checkout Pro / Preapproval**

---

## Progresso (atualizar a cada rodada)

- [x] **Fase 0 — scripts prontos**: `supabase/diagnostico_producao.sql` (somente leitura, 8 blocos)
      e `supabase/fix_storage_assets.sql` (só o trecho de storage — o `01` inteiro não pode ser
      re-rodado, reverteria `handle_new_user` do `02`/`04`). **Falta: rodar os dois no SQL Editor.**
- [x] **Fase 1 — Git + CI**: repo inicial `f272f43`; `.github/workflows/ci.yml`
      (pnpm 10.34.3 + node 22 → `pnpm typecheck` → `oxfmt --check` → `pnpm build`);
      script `typecheck` no `package.json`; `supabase/.temp/` no `.gitignore`.
- [ ] **Fase 2 — Vercel**: falta importar o repo + envs (`SITE_URL` inclusive) + domínio.
- [ ] **Fase 3 — functions/Pix**: falta re-deploy com `--no-verify-jwt` + `payment_secrets`
      + webhook registrado no MP.
- [x] **Fase 4 — assinatura (T7) — código pronto, deploy pendente**:
  - `supabase/15_plano_checkout.sql` (`subscription_payments`, `private.platform_secrets`,
    RPC `private.register_plan_payment`, realtime)
  - `supabase/functions/plans-checkout/index.ts` (preapproval + `init_point`; só dono;
    preço decidido no servidor) — **deploy mantendo verify-jwt**
  - `supabase/functions/plans-webhook/index.ts` (assinatura HMAC + estado autoritativo +
    RPC) — **deploy com `--no-verify-jwt`**
  - front: `startPlanCheckout()` em `src/lib/realdata.ts`, helpers `planLabel`/
    `planPriceLabel` em `src/lib/subscription.ts`, card **Assinatura** em
    `src/Settings.tsx` (aba Conta) e banner de retorno em `/planos` (`src/PublicSite.tsx`)
  - **Falta**: rodar a 15, publicar as 2 funções, preencher `private.platform_secrets` e
    registrar `plans-webhook` no painel do MP.
- [ ] **Fase 5 — testes + LGPD**: nada ainda.
- [ ] **Fase 6 — operação**: nada ainda.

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

1. [x] **Migração `15_plano_checkout.sql`** (idempotente, ordem após `14`) — **criada**:
   - `public.subscription_payments` (`restaurant_id`, `mp_preapproval_id` único,
     `mp_payment_id` único, `plan`, `amount`, `status`, `period_end`, `created_at`), sem DELETE
   - RLS: select só para o **dono** (`private.is_owner`); escrita **só** `service_role`
   - `private.platform_secrets` — tabela de 1 linha com o token do MP **da plataforma**
     (o S10 usa `private.payment_secrets`, que é por loja; assinatura é a plataforma
     cobrando o restaurante, então o token é outro)
   - RPC `private.register_plan_payment` (molde `private.register_payment`): upsert
     idempotente; `authorized/approved` → `restaurants.status='ativo'` (+ plano/mensalidade);
     `cancelled/paused/rejected/expired` → `inadimplente` **só** se estava `ativo`
     (quem abandonou um checkout pendente nunca assinou — o trial não é punido)
   - realtime de `subscription_payments` (best-effort, mesmo molde da parte 8 da 14)
2. [x] **`supabase/functions/plans-checkout/index.ts`** — **criada**. Exige papel **dono**
   (não `requireStaff`: gerente/caixa não podem endividar a loja); lê o token de
   `private.platform_secrets`; preço decidido no servidor (mapa `PLANS`, o cliente manda
   só `{restaurantId, plan, backUrl}`); cria a preapproval e devolve `init_point`;
   grava a linha `pending` em `subscription_payments`; `back_url` validada por regex
   (`^https://…/planos`). **Deploy mantendo o verify-jwt** (só o painel chama, com JWT;
   o retorno do checkout cai na Vercel, não aqui).
3. [x] **`supabase/functions/plans-webhook/index.ts`** — **criada**. Valida `x-signature`
   (HMAC do manifest, mesmo código do `payments-webhook`) contra
   `platform_secrets.mp_webhook_secret`; assinatura ausente/errada → 401 e nada é tocado;
   lê o estado autoritativo (`GET /preapproval/{id}`; para o tópico `payment` resolve
   `payment.preapproval.id` e confere o valor); plano/valor vêm da linha do checkout
   (`metadata` é o fallback) e tudo é aplicado pela RPC. **Deploy com `--no-verify-jwt`.**
4. [x] **Front** — **implementado**:
   - `startPlanCheckout()` em `src/lib/realdata.ts` (403/404/409/502 traduzidos; nunca trava)
   - card **Assinatura** em `src/Settings.tsx` (aba Conta): resumo por `subscriptionState()`,
     botão "Assinar por R$ X/mês" só para o dono e só quando o estado não é `ativo`
   - `planLabel`/`planPrice`/`planPriceLabel` em `src/lib/subscription.ts` (preço único no front)
   - banner de retorno em `/planos` (`src/PublicSite.tsx`) quando `?assinatura=retorno`
   - `PlanLimitModal.tsx`/`SubscriptionGate.tsx` seguem apontando para `/planos` (D10/D16)
5. [ ] E2E: assinar → `status='ativo'` → limite de mesas libera → cancelar no MP →
   webhook → `suspenso` → `SubscriptionGate` bloqueia.

### Verificação

- [x] `pnpm typecheck` + `pnpm build` + `pnpm format` verdes (2026-10-07).
- [ ] Fluxo real com cartão de teste do MP (homologação) do começo ao fim.
- [ ] `platform_secrets`, `payment_secrets` e `subscription_payments` ilegíveis pelo anon (42501).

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
