# Checkout transparente na landing /planos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Modal de assinatura (cartão 100% transparente + Pix/boleto via redirect) nos cards "Assinar" da landing, ativando o plano na hora.

**Architecture:** SDK oficial MercadoPago.js v2 (`cardForm` em iframe) no modal React; edge function `plans-subscribe` cria a preapproval com plano + `card_token_id` e ativa via RPC `private.register_plan_payment`; chave pública em `private.platform_secrets.mp_public_key` entregue pelo `plans-checkout`. O `LandingPurchase` ganha `restaurantId`/`onVerified` e o App (não o PublicSite) renderiza o modal.

**Tech Stack:** React 19 + TS (vitest/jsdom), Supabase Edge Functions (Deno), MercadoPago API `preapproval` com `preapproval_plan_id`.

**Spec:** `docs/superpowers/specs/2026-10-23-checkout-transparente-landing-design.md`

## Global Constraints

- Preço NUNCA vem do corpo da requisição: vem do plano MP (auto_recurring) e do `PLANS` do servidor.
- Nenhuma credencial do MP no `.env`: access token e public key só em `private.platform_secrets`.
- `verify-jwt` LIGADO em todas as functions (`plans-checkout`, `plans-subscribe`).
- Só o DONO do restaurante assina (`requireOwner`).
- Front: TypeScript estrito, mensagens pt-BR, sem novas dependências npm (SDK via script).
- Formatação: `pnpm format` (oxfmt, escopo `src vite.config.ts vitest.config.ts index.html`).
- Pipeline verde antes de cada commit final de tarefa: `pnpm typecheck && pnpm test && pnpm build`.
- Deploy: `npx supabase functions deploy <fn> --project-ref sojxypzxtowutyatjbqj`; migração: `npx supabase db query --linked`.
- NÃO commitar: scratch `anotação`, `.env.example`.

## Review Focus

- **Token de cartão ausente no `getCardFormData()`** (SDK falhou a tokenizar): esperado — alerta em pt-BR e NENHUMA chamada de rede. Testado no Task 6 (`rejeita submit sem token e não chama a rede`).
- **RPC falha ou status `pending` na criação** (`activated=false`): esperado — modal NÃO mostra sucesso; cai no `verifySubscription` (uma única vez) e mostra "processamento"/erro. Testado no Task 6 (2 casos).
- **Throttle de 60s do verify** consumido pelo caminho pending: esperado — banner "Já fiz o pagamento" pode mostrar "aguarde" nos 60s seguintes; por isso o modal chama `verifySubscription` no máximo 1x por tentativa (teste `chama o verify no máximo uma vez por tentativa`).
- **Unmount com fetch/subscribe em voo** (X travado durante `enviando`, mas o efeito de montagem do SDK pode resolver depois de fechar): esperado — flag `cancelled` + `destroy()` no cleanup; sem setState pós-unmount. Testado no Task 6 (`destroi o formulário ao fechar`).
- **Re-deploy do `plans-checkout` não pode quebrar o fluxo hospedado vivo**: a action `public-key` precisa vir ANTES da validação de `restaurantId`/`plan`/`backUrl` e sem tocar no resto. Verificação manual pós-deploy (Task 8): usuário refaz um redirect hospedado do Settings com sucesso.

---

### Task 1: Migração 17 — `mp_public_key`

**Files:**
- Create: `supabase/17_chave_publica_mp.sql`

**Interfaces:**
- Produces: coluna `private.platform_secrets.mp_public_key text` (linha única `id = true`).

- [ ] **Step 1: Criar o arquivo da migração**

```sql
-- 17_chave_publica_mp.sql — checkout transparente (2026-10-23).
--
-- A public key do Mercado Pago entra no browser (SDK do form de cartão),
-- mas segue a MESMA regra do access token (14/15): nada no .env — mora em
-- private.platform_secrets e é entregue pelo plans-checkout (verify-jwt).
-- Linha única (id = true): trocar teste <-> produção = um UPDATE.

alter table private.platform_secrets
  add column if not exists mp_public_key text;

comment on column private.platform_secrets.mp_public_key is
  'Public key do app do Mercado Pago (SDK do checkout transparente; TEST- em homologacao, producao em producao)';
```

- [ ] **Step 2: Aplicar no banco linkado**

Run: `npx supabase db query --linked -f supabase/17_chave_publica_mp.sql`
Expected: sem erro (confirmação extra: `select mp_public_key from private.platform_secrets where id = true;` retorna 1 linha, valor null).

- [ ] **Step 3: Commit**

```bash
git add supabase/17_chave_publica_mp.sql
git commit -m "feat(assinatura): migração 17 — mp_public_key em platform_secrets"
```

---

### Task 2: `_shared/plans.ts` + action `public-key` no plans-checkout

**Files:**
- Create: `supabase/functions/_shared/plans.ts`
- Modify: `supabase/functions/plans-checkout/index.ts` (remove `PLANS`/`ensureMpPlan` locais; importa do shared; `SecretsRow` ganha `mp_public_key?: string | null`; `handleStart` ganha branch `action === "public-key"`)

**Interfaces:**
- Produces (`_shared/plans.ts`):
  - `export const PLANS: Record<string, { label: string; amount: number }>` — `basico` (Básico, 49.9), `profissional` (Profissional, 89.9).
  - `export type MpPlanResult = { planId: string; initPoint: string } | { error: string }`
  - `export async function ensureMpPlan(accessToken: string, label: string, amount: number, restaurantId: string): Promise<MpPlanResult>` — mesmo corpo do atual (cache por search exato, create com notification_url removido), mas retorna também o id: `{ planId: String(match.id), initPoint: String(match.init_point) }`; no create exige `body.id` e `body.init_point` presentes.
- Produces (`plans-checkout`): request `{ action: "public-key" }` → 200 `{ ok: true, publicKey }` | 409 `{ error: "integration_not_configured" }`; fluxo existente `{restaurantId, plan, backUrl}` inalterado.

- [ ] **Step 1: Criar `_shared/plans.ts`**

Mover literalmente: cabeçalho explicativo, `PLANS`, e `ensureMpPlan` (com `SUPABASE_URL` do `Deno.env` dentro do módulo), acrescentando `planId` ao retorno conforme o bloco acima. Comentário no topo: compartilhado por plans-checkout (hospedado) e plans-subscribe (transparente).

- [ ] **Step 2: Reescrever o plans-checkout para importar do shared**

- Deletar `PLANS` e `ensureMpPlan` do `index.ts`.
- `import { PLANS, ensureMpPlan } from "../_shared/plans.ts";`
- `type SecretsRow` ganha `mp_public_key?: string | null`.
- Em `handleStart`, logo após o parse do body e ANTES das validações de `restaurantId`:

```ts
  // Checkout transparente (spec 2026-10-23): a public key só vai pro
  // browser de quem está logado (verify-jwt aqui) — mesma regra do token.
  if (body.action === "public-key") {
    const { data } = await admin
      .schema("private")
      .from("platform_secrets")
      .select("mp_public_key")
      .eq("id", true)
      .maybeSingle();
    const publicKey = (data as { mp_public_key?: string } | null)?.mp_public_key;
    if (!publicKey) return json(409, { error: "integration_not_configured" });
    return json(200, { ok: true, publicKey });
  }
```

- Ajustar o uso de `ensureMpPlan` para o novo retorno (`planId`/`initPoint`).

- [ ] **Step 3: Checagem de sintaxe Deno (padrão do projeto)**

Run: `npx tsc --noEmit --noResolve --allowImportingTsExtensions --module esnext --target es2022 --moduleResolution bundler supabase/functions/plans-checkout/index.ts supabase/functions/_shared/plans.ts`
Expected: só erros de tipos globais Deno (se aparecerem, são ignorados); nenhum erro de sintaxe/parse.

- [ ] **Step 4: Deploy**

Run: `npx supabase functions deploy plans-checkout --project-ref sojxypzxtowutyatjbqj`
Expected: `Deployed functions/plans-checkout`.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/_shared/plans.ts supabase/functions/plans-checkout/index.ts
git commit -m "feat(assinatura): public key via plans-checkout + ensureMpPlan em _shared"
```

---

### Task 3: Edge function `plans-subscribe`

**Files:**
- Create: `supabase/functions/plans-subscribe/index.ts`

**Interfaces:**
- Consumes: `PLANS`, `ensureMpPlan` de `_shared/plans.ts`; RPC `private.register_plan_payment(p_restaurant_id uuid, p_plan text, p_amount numeric, p_status text, p_preapproval_id text, p_payment_id text, p_period_end timestamptz)` — ativa (`restaurants.status='ativo'`) quando `p_status in ('authorized','approved')`; `requireOwner` (cópia do padrão do plans-checkout: JWT → admin client → busca membership → `role === "dono"` → 403 se não).
- Produces: POST `{ restaurantId: string(uuid), plan: "basico"|"profissional", cardTokenId: string, holderEmail?: string }` →
  - 200 `{ ok: true, activated: boolean, status: string, preapprovalId: string }`
  - 400 `{ error: "Pedido inválido." }`
  - 402 `{ error: string }` — causa legível do MP ou "O Mercado Pago recusou o pagamento. Confira os dados do cartão."
  - 403/404/409 idem plans-checkout
  - 500 `{ error: "Falha ao ativar a assinatura." }` (RPC falhou — mas ver fluxo abaixo: só 500 se a própria criação no MP falhar; RPC falha → 200 com activated=false)
  - 502 `{ error: "Falha ao consultar o gateway." }` (MP 401 sem causa = token da plataforma; MP ≥ 500)

- [ ] **Step 1: Escrever a função**

Estrutura (mesmo esqueleto do plans-checkout: CORS, Deno.serve, OPTIONS, JSON body, `requireOwner`):

1. Valida body (UUID `restaurantId` regex, `plan in PLANS`, `cardTokenId` string não vazia ≤ 255) → 400.
2. `requireOwner(restaurantId, user.id)` → 403.
3. Token de `platform_secrets` → ausente → 409 `integration_not_configured`.
4. `ensureMpPlan(token, PLANS[plan].label, PLANS[plan].amount, restaurantId)` → `{error}` → 502.
5. `POST https://api.mercadopago.com/preapproval` com payload mínimo:

```ts
{
  preapproval_plan_id: planId,
  card_token_id: cardTokenId,
  external_reference: restaurantId,
  status: "authorized",
  back_url: `${SUPABASE_URL}/planos`,       // exigido em alguns fluxos; sem redirect real aqui
  ...(holderEmail ? { payer_email: holderEmail } : {}),
}
```

6. Recusa do MP (`!ok || !body?.id`): loga status+body; `cause` legível (`body.cause[].description` ≤ 160 chars, join) → 402 com essa causa ou mensagem genérica; se 401 sem causes e sem message → 502. ≥ 500 → 502.
7. Sucesso: `status = String(body.status ?? "authorized")`; RPC:

```ts
const { data: result, error: rpcError } = await admin.schema("private").rpc("register_plan_payment", {
  p_restaurant_id: restaurantId,
  p_plan: plan,
  p_amount: PLANS[plan].amount,
  p_status: status,
  p_preapproval_id: String(body.id),
  p_payment_id: null,
  p_period_end: body.next_payment_date ?? null,
});
```

  `rpcError` ou `result.ok === false` → **NÃO** 500: loga erro e responde 200 `{ ok: true, activated: false, status, preapprovalId }` — a assinatura EXISTE no MP e o front reconcilia pelo `verifySubscription` (busca por `external_reference`, RPC idempotente). Evita loop de "retry = 2ª assinatura" com token já queimado.
8. Responde 200 `{ ok: true, activated: status === "authorized" || status === "approved", status, preapprovalId }`.

Comentário no topo explicando o modelo "assinatura com plano exige cartão" e a primeira cobrança agendada (~1h) com webhook/verify de rede de segurança.

- [ ] **Step 2: Checagem de sintaxe**

Run: mesma do Task 2 com o caminho `supabase/functions/plans-subscribe/index.ts`
Expected: sem erros de sintaxe.

- [ ] **Step 3: Deploy**

Run: `npx supabase functions deploy plans-subscribe --project-ref sojxypzxtowutyatjbqj`
Expected: `Deployed functions/plans-subscribe`.

- [ ] **Step 4: Commit**

```bash
git add supabase/functions/plans-subscribe/index.ts
git commit -m "feat(assinatura): plans-subscribe — preapproval com plano + cartão, ativação via RPC"
```

---

### Task 4: `src/lib/mpSdk.ts` (TDD)

**Files:**
- Test: `src/lib/mpSdk.test.ts`
- Create: `src/lib/mpSdk.ts`

**Interfaces:**
- Produces (consumidos pelo Task 6):
  - `export type MpCardFormData = { token?: string; paymentMethodId?: string; issuerId?: string; amount?: string; installments?: string; cardholderEmail?: string; identificationNumber?: string; identificationType?: string }`
  - `export type MpCardForm = { getCardFormData: () => MpCardFormData; destroy?: () => void }`
  - `export type MpCardFormConfig = { amount: string; form: Record<string, { id: string; placeholder?: string }>; callbacks: { onFormMounted?: (error?: unknown) => void; onSubmit?: (event?: { preventDefault?: () => void }) => void | Promise<void> } }`
  - `export function loadMpSdk(): Promise<void>`
  - `export function createCardForm(publicKey: string, config: MpCardFormConfig): MpCardForm` (usa `(window as { MercadePago... })` — NOME EXATO: `window.MercadoPago`, construtor `(publicKey: string, options?: { locale?: string }) => { cardForm: (c: MpCardFormConfig & { iframe?: boolean }) => MpCardForm }`)

- [ ] **Step 1: Escrever o teste falhando**

`src/lib/mpSdk.test.ts` (vi.resetModules + dynamic import por teste; helpers `appendScript()` que adiciona `script[src="https://sdk.mercadopago.com/js/v2"]` ao head e `flush()` = microtask):

1. `injeta o script do SDK uma vez` — chama `loadMpSdk()`; assere 1 script com src correto no head.
2. `reusa a promessa na segunda chamada` — 2ª `loadMpSdk()` retorna a mesma Promise (assere `p1 === p2`) e não injeta 2º script.
3. `resolve quando o script carrega` — `await` resolve após `script.dispatchEvent(new Event("load"))`.
4. `rejeita quando o script falha e permite nova tentativa` — rejeita com `mp_sdk_load_failed` no `error`; novo `loadMpSdk()` injeta script NOVO (sem memo após falha).
5. `resolve sem injetar quando o MercadoPago já está na página` — `window.MercadoPago = class {}` + script já presente → resolve sem promessa pendente (assere resolução imediata).
6. `rejeita após 15s sem carregar` — fake timers: avança 15000ms → rejeita `mp_sdk_timeout`.
7. `createCardForm instancia o SDK e repassa o config` — `window.MercadoPago` falso captura `(pk, {locale:"pt-BR"})` e retorna `cardForm` capturando `{iframe: true, ...config}`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm test -- src/lib/mpSdk.test.ts`
Expected: FAIL (módulo não existe).

- [ ] **Step 3: Implementar `src/lib/mpSdk.ts`**

- `SDK_SRC = "https://sdk.mercadopago.com/js/v2"`.
- `loadMpSdk()`: memo de Promise em escopo de módulo; se `window.MercadoPago` definido ou script com src já presente E global definido → resolve; injeta `<script async>` no `document.head` se não existir; listeners `load`/`error`; `error` zera o memo (permite retry); timeout 15s rejeita `mp_sdk_timeout` e zera o memo.
- `createCardForm(publicKey, config)`: `new MercadoPago(publicKey, { locale: "pt-BR" }).cardForm({ iframe: true, ...config })`.
- Comentário: camada fina sobre o SDK v2; testável sem rede.

- [ ] **Step 4: Rodar e ver passar**

Run: `pnpm test -- src/lib/mpSdk.test.ts`
Expected: PASS (7 testes).

- [ ] **Step 5: Commit**

```bash
git add src/lib/mpSdk.test.ts src/lib/mpSdk.ts
git commit -m "feat(assinatura): mpSdk — loader do SDK MercadoPago v2 com memo e timeout"
```

---

### Task 5: `realdata` — `fetchPlanPublicKey` + `subscribeWithCard`

**Files:**
- Modify: `src/lib/realdata.ts` (logo após `startPlanCheckout`)

**Interfaces:**
- Consumes: `supabase`, `planCheckoutError` (existente).
- Produces:
  - `export async function fetchPlanPublicKey(): Promise<{ publicKey: string | null; error: string | null }>` — invoke `plans-checkout` com `{ action: "public-key" }`; `ok === true && typeof publicKey === "string"` → publicKey; senão `error: planCheckoutError(status)` (409 → mensagem de homologação já existente); catch → genérica.
  - `const PLAN_SUBSCRIBE_STATUS_MESSAGES: Record<number, string>` — 402 "O Mercado Pago recusou o pagamento. Confira os dados do cartão.", 403 "Somente o dono do restaurante pode assinar o plano.", 404 "A assinatura online ainda não foi publicada. Fale com o suporte.", 409 (igual ao do hospedado), 500 "Não foi possível concluir a assinatura. Tente novamente em instantes.", 502 "O gateway de pagamento não respondeu. Tente novamente em instantes."; helper `subscribePlanError(status?: number, serverMessage?: string)` → serverMessage || mapa || "Não foi possível concluir a assinatura. Tente novamente em instantes."
  - `export async function subscribeWithCard(input: { restaurantId: string; plan: "basico" | "profissional"; cardTokenId: string; holderEmail?: string }): Promise<{ activated: boolean; error: string | null }>` — invoke `plans-subscribe`; sem cliente → erro de configuração; no erro HTTP tenta extrair `error.context.json()` (FunctionsHttpError) e `data?.error` antes de cair no mapa de status; `ok === true` → `{ activated: raw.activated === true, error: null }`.

- [ ] **Step 1: Implementar (padrão sem teste unitário, igual a `startPlanCheckout` — sem infra de mock do supabase)**

- [ ] **Step 2: Typecheck**

Run: `pnpm typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/lib/realdata.ts
git commit -m "feat(assinatura): realdata — fetchPlanPublicKey e subscribeWithCard"
```

---

### Task 6: `PlanCheckoutModal` (TDD)

**Files:**
- Test: `src/PlanCheckoutModal.test.tsx`
- Create: `src/PlanCheckoutModal.tsx`

**Interfaces:**
- Consumes: `loadMpSdk`, `createCardForm`, tipos de `./lib/mpSdk`; `fetchPlanPublicKey`, `subscribeWithCard`, `verifySubscription` de `./lib/realdata`; `planPrice`, `planPriceLabel` de `./lib/subscription`.
- Produces (consumidos pelo Task 7):
  - `export default function PlanCheckoutModal(props: { plan: "basico" | "profissional"; restaurantId: string; onHosted: (plan: "basico" | "profissional") => Promise<string | null>; onVerified: () => void; onClose: () => void }): JSX.Element`

- [ ] **Step 1: Escrever o teste falhando**

`src/PlanCheckoutModal.test.tsx` — `vi.mock("./lib/mpSdk", ...)` e `vi.mock("./lib/realdata", ...)`; o fake de `createCardForm` captura o config e devolve `{ getCardFormData, destroy }` controláveis pelo teste (teste chama `captured.callbacks.onFormMounted()` / `captured.callbacks.onSubmit(event)`); `fetchPlanPublicKey` → `{ publicKey: "TEST-fake", error: null }`; `loadMpSdk` resolve.

Testes:
1. `monta o formulário e habilita o Assinar` — render → waitFor createCardForm chamado → `onFormMounted()` sem erro → botão `Assinar por R$ 49,90/mês` habilitado.
2. `rejeita submit sem token e não chama a rede` — `getCardFormData` → `{}` → submit → alerta "Não foi possível ler os dados do cartão" visível; `subscribeWithCard` NÃO chamado; botão segue habilitado.
3. `sucesso no cartão religa e mostra a tela de sucesso` — token ok, `subscribeWithCard` → `{ activated: true, error: null }` → `onVerified` chamado; "Assinatura ativa!" na tela; botão "Fechar" chama `onClose`.
4. `recusa mostra alerta e libera nova tentativa` — `subscribeWithCard` → `{ activated: false, error: "O Mercado Pago recusou o pagamento." }` → alerta visível; botão reabilitado; 2º submit → `subscribeWithCard` chamado 2x.
5. `ativação diferida cai no verify e mostra sucesso quando ativo` — `{ activated: false, error: null }` + `verifySubscription` → `{ outcome: "ativo", message: "..." }` → `onVerified` chamado; sucesso na tela; `verifySubscription` chamado exatamente 1x.
6. `status pendente mostra processamento, não sucesso` — subscribe `{activated:false,error:null}` + verify → `{ outcome: "pendente", message: "Pagamento em processamento..." }` → mensagem do verify visível; SEM "Assinatura ativa!".
7. `aba Pix ou boleto usa o checkout hospedado` — clica na aba "Pix ou boleto" → botão "Continuar para o Mercado Pago" → `onHosted` chamado com o plan.
8. `falha do SDK oferece o fallback hospedado` — `loadMpSdk` rejeita → alerta + botão "Pagar no Mercado Pago" → `onHosted`.
9. `destroi o formulário ao fechar` — render+mount → unmount → `destroy` chamado; e `onClose` no X.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm test -- src/PlanCheckoutModal.test.tsx`
Expected: FAIL (módulo não existe).

- [ ] **Step 3: Implementar `src/PlanCheckoutModal.tsx`**

Comportamento (espelha o padrão dos modais do App — overlay `fixed inset-0 z-50 bg-black/50`, `role="dialog" aria-modal="true"`, painel `bg-white rounded-2xl`):

- Estado: `aba: "cartao" | "pix"`, `fase: "carregando" | "pronto" | "falha" | "enviando" | "sucesso" | "processando"`, `erro: string | null`, `pixEnviando: boolean`.
- Header: `planLabel(plan)` + `planPriceLabel(plan)/mês` + X (`disabled` enquanto `enviando`).
- Efeito no `aba === "cartao"` (cleanup: flag cancelled + `formRef.destroy?.()`):
  `fetchPlanPublicKey` → `loadMpSdk` → `createCardForm(publicKey, { amount: String(planPrice(plan)), form: {...ids com prefixo form-checkout__...}, callbacks: { onFormMounted, onSubmit } })`.
  `onFormMounted(error)` → erro ⇒ fase "falha" + alerta; ok ⇒ fase "pronto" + força select de parcelas em valor "1" e `disabled` (mensalidade não parcela). Qualquer rejeição ⇒ fase "falha" + alerta + botão "Pagar no Mercado Pago" (onHosted).
- Form (cartão): inputs `form-checkout__cardNumber | expirationDate | securityCode | cardholderName | email | identificationType (select) | identificationNumber | installments (select, disabled) | issuer (select, hidden)` — todos no DOM desde o render para o `cardForm` achar.
- `submitCard`: `getCardFormData()` sem `token` → alerta (caso 2); com token → fase "enviando" → `subscribeWithCard({ restaurantId, plan, cardTokenId: token, holderEmail })`:
  - `error` → alerta + fase "pronto";
  - `activated` → `onVerified()` + fase "sucesso";
  - senão → `verifySubscription(restaurantId)` (1x): outcome `ativo` → `onVerified()` + "sucesso"; outcome `pendente` → fase "processando" + mensagem do verify; demais → alerta com `message` + fase "pronto".
- Aba Pix: texto explicativo + botão "Continuar para o Mercado Pago" (`pixEnviando` enquanto `onHosted(plan)` não retorna; erro string → alerta; `null` = redirecionando, fica travado).
- Fechamento: X, clique no overlay e Esc (`useEffect` com keydown) — todos no-ops enquanto `enviando`.
- Sucesso: "Assinatura ativa!" + "Seu painel já foi religado." + botão "Fechar" → `onClose()`.
- Estilos Tailwind; inputs `h-11 rounded-xl border px-3`; botão primário âmbar `bg-amber-500 text-white`.
- Export default; comentário de cabeçalho citando a spec.

- [ ] **Step 4: Rodar e ver passar**

Run: `pnpm test -- src/PlanCheckoutModal.test.tsx`
Expected: PASS (9 testes).

- [ ] **Step 5: Commit**

```bash
git add src/PlanCheckoutModal.test.tsx src/PlanCheckoutModal.tsx
git commit -m "feat(assinatura): PlanCheckoutModal — cartão transparente + Pix hospedado"
```

---

### Task 7: Wiring no App + tipo LandingPurchase + fixture do PublicSite

**Files:**
- Modify: `src/PublicSite.tsx` (só o type `LandingPurchase`)
- Modify: `src/App.tsx` (estado do modal, `landingPurchase`, render)
- Modify: `src/PublicSite.test.tsx` (fixture `purchase`)

**Interfaces:**
- Consumes: `PlanCheckoutModal` (Task 6), `runPlanCheckout`, `refreshMembership`, `membership` (App), contrato atual do `Plans`.
- Produces: `LandingPurchase = { canAssinar: boolean; restaurantId: string; onSubscribe: (plan: "basico" | "profissional") => Promise<string | null>; onVerified: () => void }`.

- [ ] **Step 1: Atualizar o tipo em `PublicSite.tsx`**

Adicionar ao `LandingPurchase` (com doc-comment: modal é renderizado pelo App; `onVerified` religa a membership sem reload).

- [ ] **Step 2: Teste falhando na fixture**

Em `PublicSite.test.tsx`, fixture de purchase ganha `restaurantId: "uuid"`, `onVerified: vi.fn()`. Rodar `pnpm test -- src/PublicSite.test.tsx` → FAIL de tipo (typecheck do vitest não roda, mas o typecheck global acusa; garantir o mesmo comportamento nos 5 testes) — na prática: `pnpm typecheck` acusa e os 5 testes continuam PASS.

- [ ] **Step 3: Wiring no App**

- `import PlanCheckoutModal from "./PlanCheckoutModal";`
- `const [checkoutModalPlan, setCheckoutModalPlan] = useState<"basico" | "profissional" | null>(null);`
- `landingPurchase` (junto ao `subscribeThenCheckout`):

```ts
const landingPurchase: LandingPurchase | null = userId
  ? {
      canAssinar: (membership?.role ?? "dono") === "dono" && subscription !== "ativo",
      restaurantId: membership?.restaurant.id ?? "",
      onSubscribe: async (chosen) => {
        if (!membership) return "Sua loja ainda está carregando. Aguarde um instante e tente novamente.";
        setCheckoutModalPlan(chosen);
        return null;
      },
      onVerified: refreshMembership,
    }
  : null;
```

- No return final do App (landing): envolver em fragment e renderizar, junto ao `PublicSite`:

```tsx
{checkoutModalPlan && membership && (
  <PlanCheckoutModal
    plan={checkoutModalPlan}
    restaurantId={membership.restaurant.id}
    onHosted={runPlanCheckout}
    onVerified={refreshMembership}
    onClose={() => setCheckoutModalPlan(null)}
  />
)}
```

- Remover a chamada a `landingPurchase` antiga (~linha 2253) — o objeto passa a ser o de cima. `Plans` continua recebendo `purchase={landingPurchase}`.

- [ ] **Step 4: Pipeline completo**

Run: `pnpm format && pnpm typecheck && pnpm test && pnpm build`
Expected: 4 PASS (122+9+7 = ~138 testes).

- [ ] **Step 5: Commit**

```bash
git add src/PublicSite.tsx src/App.tsx src/PublicSite.test.tsx
git commit -m "feat(assinatura): modal de checkout transparente na landing (App)"
```

---

### Task 8: Validação manual (sem commit)

- [ ] **Step 1: Checklist com o usuário (ambiente TESTE)**

1. Preencher a public key TEST em `private.platform_secrets` (SQL fornecido pelo usuário — `update private.platform_secrets set mp_public_key = 'TEST-...' where id = true;`).
2. Navegador logado como dono, `/planos` → "Assinar" → modal abre → cartão `5031 4332 1540 6351`, CVV 123, data futura, CPF qualquer → Assinar → tela de sucesso, banner some, cards viram "Ir para o painel" **sem reload**.
3. Aba "Pix ou boleto" → redirect ao checkout → pagar Pix no sandbox → retorno em `/planos?assinatura=retorno` → auto-verify + membership religada.
4. Regressão do hospedado: Settings → Assinatura → "Assinar plano" → redirect funciona (protege o re-deploy do Task 2).
5. Cancelar assinatura TESTE no painel MP (preapproval) antes de ir pra produção.

- [ ] **Step 2: Pendências de produção (após validação)**

- Trocar `mp_access_token` para o token de PRODUÇÃO (`APP_USR-...`) e `mp_public_key` para a pública de produção.
- Webhook global no painel MP (checar URL do `plans-webhook` em `PUBLICACAO.md`).
- Push ao GitHub (~20 commits) → CI roda.
