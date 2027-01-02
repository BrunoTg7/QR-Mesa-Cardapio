# Plano: Reconciliação do Mercado Pago (backoff sob demanda)

Spec fonte (aprovado): `docs/superpowers/specs/2026-10-17-reconciliacao-mercado-pago-design.md`
Commits anteriores: fixes de segurança `bca61b5`, spec `557421a` + `5161a2a` (exceção localhost).
Estado do repo: pipeline verde (typecheck, 81 testes, oxfmt), working tree limpo, dev server em `http://localhost:8443`.

Commits: o "commit 3" da spec (implementação) é subdividido em um por task - ordem e
conteúdo preservados; o `backUrl` continua sendo o commit separado ao final (spec §7).

O webhook deixa de ser a única fonte: um clique/botão no front dispara `plans-verify`
(edge function, verify-jwt LIGADO), que consulta `GET /preapproval/{id}` e reaplica o
estado autoritativo do MP pela MESMA RPC idempotente `private.register_plan_payment`
(migração 15). Nenhuma mudança em tabela, segredo, webhook ou RPC.

## Decisões fixadas no planejamento (lacunas da spec, resolvidas inline)

1. **Outcome `rejeitado` novo.** A spec §4 não cobre o caso "MP respondeu
   cancelled/paused/rejected/expired" - sem ele o front mostraria mensagem mentirosa
   (sem-cobranca/erro). Adiciona 1 linha na tabela §4 + lista do banner §3 (Task 0).
2. **`verifyMessage(outcome, httpStatus?)`.** §4 mapeia 4 mensagens de erro diferentes
   para o MESMO outcome `erro` - a assinatura de 1 parâmetro da spec §3 é ambígua; o
   `httpStatus` só discrimina essas 4 linhas (Task 0 corrige a spec).
3. **Resultados vazios = `sem-cobranca`.** `verifyResultOutcome([])` é função total;
   cobre `checked:false` e respostas 200 sem `results`.
4. **Throttle tentativa-base:** o timestamp é gravado ANTES do `invoke` - toda tentativa
   consome a janela de 60s (protege a cota da API do MP mesmo quando a chamada falha).
   Leitura/gravação de `localStorage` em try/catch (modo privado → fail-open, sem trava).
5. **`!supabase` → `erro` sem tocar o storage** (não consome janela).
6. **Banner:** estado inicial `verificando` quando `assinatura=retorno` (evita flash do
   texto estático de sucesso), guard `useRef` contra dupla invocação (StrictMode), e
   efeito só conclui depois que `sessionReady` decide se há sessão.
7. **Nota do gate** limpa no App quando `subscriptionBlocked` vira falso (evita nota
   velha se a assinatura bloquear de novo na mesma sessão).
8. **`backUrl`** vive em `supabase/functions/_shared/backurl.ts` (função pura
   importável pelo Deno E pelo vitest - o teste fica em `src/`, único escopo do include).

## Constraints globais

- Strings PT-BR **exatas** das tabelas/Seções da spec (coladas nas Interfaces de cada Task).
- verify-jwt **LIGADO** em `plans-verify`; `plans-webhook` e RPC `register_plan_payment`
  **intocados**; sem migração nova; sem segredo novo.
- Corpo do cliente nunca é fonte de verdade: status vem do GET no MP (igual ao webhook).
- Pipeline verde sempre: `pnpm typecheck` → `pnpm test` → `npx oxfmt --check src vite.config.ts vitest.config.ts index.html` → `pnpm build`.
- Duplas aspas em strings com apóstrofe; componentes com default export; mensagens de
  commit em pt-BR minúsculo, estilo `feat(assinatura): ...`.
- Funções Deno sem runtime aqui: validação **só sintática** com `tsc --noResolve`
  (saída esperada: somente códigos `TS2304` (Deno) e `TS2792`/`TS2307` (jsr:) -
  qualquer outro código = bug real). Probe já verificado com `plans-webhook`.

---

## Task 0 - Ajustes de contrato na spec (pré-implementação, docs)

**Arquivos:** `docs/superpowers/specs/2026-10-17-reconciliacao-mercado-pago-design.md`

**Passos:**
1. §4: adicionar a linha
   `| Verificado e cancelled/paused/rejected/expired | 200 results[].status | rejeitado | "O Mercado Pago não aprovou esta assinatura. Regularize em Planos para religar o acesso." |`
   logo após a linha `pendente`.
2. §3 (linha do `verifyMessage`): trocar `verifyMessage(outcome): string` por
   `verifyMessage(outcome, httpStatus?): string` com nota de 1 linha: o 2º argumento só
   discrimina as 4 mensagens de erro da §4.
3. §3 (banner do gatilho 2): incluir `rejeitado` na lista "sem-cobranca/erro/throttled → texto de erro específico".

**Verify:** reler as 3 linhas alteradas.
**Commit:** `docs(spec): status rejeitado no contrato e assinatura de verifyMessage`

---

## Task 1 - Lógica pura em `src/lib/subscription.ts` (TDD)

**Arquivos:** `src/lib/subscription.ts`, `src/lib/subscription.test.ts`, spec (já ajustada no Task 0).

**Interfaces (exatas):**

```ts
export type VerifyOutcome =
  | "ativo"
  | "pendente"
  | "rejeitado"
  | "sem-cobranca"
  | "throttled"
  | "erro";

export const VERIFY_WINDOW_MS = 60_000;

// true = pode chamar a rede. lastAt nulo/NaN = sem histórico → true.
// Janela exata (now - lastAt === 60_000) → true. Relógio para trás (now < lastAt) → false.
export function canVerify(lastAt: number | null, now: number): boolean;

// textos EXATOS da spec §4; httpStatus só discrimina outcome "erro":
//   502 → "Não foi possível consultar o gateway agora. Tente novamente em instantes."
//   409 → "A assinatura online ainda está em homologação. Fale com o suporte para ativar seu plano."
//         (idêntica à PLAN_CHECKOUT_STATUS_MESSAGES[409] de realdata.ts:1380)
//   401|403 → "Sem permissão para verificar esta assinatura."
//   404 → "A verificação ainda não foi publicada. Fale com o suporte."
//   outro/undefined → "Não foi possível verificar agora. Tente novamente em instantes."
export function verifyMessage(outcome: VerifyOutcome, httpStatus?: number): string;

// results do plans-verify → outcome. [] → "sem-cobranca".
// prioridade: qualquer authorized|approved → "ativo" > qualquer pending → "pendente"
// > fallback "rejeitado" (cancelled/paused/rejected/expired/status desconhecido).
export function verifyResultOutcome(statuses: string[]): VerifyOutcome;

// tono de UI: "ativo" | "pendente" → "success"; demais → "error".
export function verifyTone(outcome: VerifyOutcome): "success" | "error";
```

**Mensagens restantes (PT-BR exatas):**
- `ativo`: "Pagamento confirmado! Sua assinatura está ativa."
- `pendente`: "Pagamento em processamento. A ativação pode levar alguns minutos."
- `rejeitado`: "O Mercado Pago não aprovou esta assinatura. Regularize em Planos para religar o acesso."
- `sem-cobranca`: "Nenhuma cobrança encontrada para este restaurante. Se você pagou, fale com o suporte."
- `throttled`: "Verificação repetida - aguarde um minuto."

**Passos (test-first):**
1. Escrever os testes novos em `subscription.test.ts` (3 novos `describe`, estilo dos
   existentes: `it` em pt-BR, comentário de contexto no que não é óbvio).
2. Implementar em `subscription.ts` (bloco novo ao final do arquivo, comentário de
   abertura explicando a reconciliação/por que a janela protege a cota do MP).
3. `pnpm test` → verde.

**Testes (novos, ~26):**
- `describe("canVerify")`: sem histórico → true; 59_999ms → false; 60_001ms → true;
  exatamente 60_000ms → true; relógio para trás → false; lastAt NaN (storage corrompido) → true. (6)
- `describe("verifyMessage")`: 1 por outcome não-erro (5) + erro com 502, 409, 401, 403,
  404, sem status, status inesperado 500. (12)
- `describe("verifyResultOutcome")`: `[]` → sem-cobranca; `["authorized"]` → ativo;
  `["approved"]` → ativo; `["pending"]` → pendente; `["cancelled","rejected"]` → rejeitado;
  `["pending","cancelled"]` → pendente; `["authorized","pending"]` → ativo. (7)
- `describe("verifyTone")`: ativo/pendente → success; rejeitado/sem-cobranca/throttled/erro → error. (1-2)

**Verify:** `pnpm test` (só essa suite + pré-existentes) e `pnpm typecheck`.
**Commit:** `feat(assinatura): helpers puros da reconciliacao (canVerify, verifyMessage, outcomes)`

---

## Task 2 - `verifySubscription()` em `src/lib/realdata.ts`

**Arquivos:** `src/lib/realdata.ts` (bloco novo logo após `startPlanCheckout`, ~linha 1415,
comentário de abertura no molde do bloco do checkout linhas 1370-1375).

**Interface (exata):**

```ts
export type VerifySubscriptionResult = { outcome: VerifyOutcome; message: string };

export async function verifySubscription(restaurantId?: string): Promise<VerifySubscriptionResult>;
```

**Comportamento (ordem importa):**
1. `if (!supabase)` → `{ outcome: "erro", message: verifyMessage("erro") }` - sem tocar storage.
2. chave: `` `verify:${restaurantId ?? "all"}` `` em `localStorage` (leitura em
   try/catch → `null` em falha; normalizar com `Number` + `Number.isFinite`).
3. `!canVerify(last, Date.now())` → `{ outcome: "throttled", message: verifyMessage("throttled") }` - **sem invoke**.
4. Gravar `String(Date.now())` na chave **antes** do invoke (tentativa-base - decisão 4).
5. `supabase.functions.invoke("plans-verify", { body: restaurantId ? { restaurantId } : {} })`.
6. `error` → `httpStatus = (error as { context?: { status?: number } }).context?.status` →
   `{ outcome: "erro", message: verifyMessage("erro", status) }` (mesmo padrão de
   `startPlanCheckout` linha 1404).
7. `data`: `raw.ok !== true` → erro genérico; senão
   `statuses = Array.isArray(raw.results) ? raw.results.map((r) => String(r?.status ?? "")) : []`
   (o shape `checked:false` não traz `results` → cai em `[]` → sem-cobranca) →
   `outcome = verifyResultOutcome(statuses)` → message via `verifyMessage(outcome)`.
8. `catch` → `{ outcome: "erro", message: verifyMessage("erro") }` (falha de rede sem status).

**Sem teste novo** (glue de rede no mesmo molde de `startPlanCheckout`, que não tem;
todo o contrato de tradução é puro e coberto na Task 1).
**Verify:** `pnpm typecheck` + `pnpm test` (nada quebra).
**Commit:** `feat(assinatura): verifySubscription com throttle de 60s`

---

## Task 3 - Edge function `supabase/functions/plans-verify/index.ts`

**Arquivos:** `supabase/functions/plans-verify/index.ts` (novo), `PUBLICACAO.md`.

**Contrato (corpo/retorno):**
- `POST` + CORS mesmo molde do `plans-checkout` (copiar `corsHeaders`/`json`/constantes de
  env/`UUID_RE`/topo do `Deno.serve`: OPTIONS → POST → credenciais → header Authorization → body).
- Corpo: `{ restaurantId? }`.
- **Com `restaurantId`:** UUID inválido → `400 {"error":"Requisição inválida."}`;
  `requireOwner` **cópia literal** de `plans-checkout/index.ts:51-73` (scoped client +
  `getUser` + papel `dono`) → `401/403` passthrough.
- **Sem `restaurantId`:** scoped client → `auth.getUser()` (401 se falhar) →
  `restaurant_members.select("restaurant_id").eq("user_id", ...).eq("role", "dono")` →
  lista de alvos (0 alvos → responde `200 {"ok":true,"checked":false,"reason":"no_subscription"}`).
- Segredos **depois** da autorização (mesma ordem do checkout): `admin.schema("private")
  .from("platform_secrets").select("mp_access_token").eq("id", true).maybeSingle()` →
  sem token → `409 {"error":"integration_not_configured"}` (contrato §2).
- Por alvo (modo `all` = 1 GET por loja, sem paralelismo):
  1. Linha mais recente de `subscription_payments` com preapproval:
     `.select("plan, amount, mp_preapproval_id").eq("restaurant_id", id)
     .not("mp_preapproval_id", "is", null).order("created_at", { ascending: false })
     .limit(1).maybeSingle()` - sem linha → `continue`.
  2. `GET https://api.mercadopago.com/preapproval/{id}` com header
     `Authorization: Bearer ${mp_access_token}` e `signal: AbortSignal.timeout(8000)`
     (helper local `mpGet` copiado de `plans-webhook:90-93` + signal). Falha/timeout/`!ok`
     → `502 {"error":"Falha ao consultar o gateway."}` (try/catch no fetch pega AbortError
     → 502; catch externo do `Deno.serve` → 500).
  3. Mapeia `status` **cópia literal** de `plans-webhook:184-197` (authorized/cancelled/
     paused/rejected/expired/pending) - comentário `// espelho do plans-webhook`.
  4. `plan = planOr(row.plan ?? preapproval.metadata?.plan)`,
     `amount = amountOf(row.amount ?? preapproval.transaction_amount)` - helpers `planOr`/
     `amountOf` copiados de `plans-webhook:97-103`.
  5. RPC `admin.schema("private").rpc("register_plan_payment", { p_restaurant_id: id,
     p_plan, p_amount, p_status, p_preapproval_id, p_payment_id: null,
     p_period_end: preapproval.next_payment_date ?? null })` - `result.ok === false` →
     `console.error` + `500` (fail-safe: nada mais é aplicado).
  6. `results.push({ restaurantId: id, status })`.
- Fim: `results` vazio → `200 {"ok":true,"checked":false,"reason":"no_subscription"}`;
  senão `200 {"ok":true,"checked":true,"results":[{restaurantId,status}]}`.

**Passos:**
1. Escrever a função (import `jsr:@supabase/supabase-js@2`).
2. Validar sintaxe:
   `npx tsc --noResolve --skipLibCheck --target esnext --module esnext supabase/functions/plans-verify/index.ts`
   → saída com **somente** `TS2304`/`TS2792`.
3. `PUBLICACAO.md`: linha de deploy junto das demais funções:
   `supabase functions deploy plans-verify` (comentário: **MANTER verify-jwt - só o painel chama**).

**Verify:** passo 2 + releitura do diff contra os trechos copiados (requireOwner/status/RPC).
**Commit:** `feat(api): edge function plans-verify (verify-jwt ligado)`

---

## Task 4 - Gate: promise + `note` (`SubscriptionGate` + `App`)

**Arquivos:** `src/SubscriptionGate.tsx`, `src/SubscriptionGate.test.tsx`, `src/App.tsx`.

**Interfaces:**

```ts
// SubscriptionGate Props - muda só isto:
onRefresh: () => void | Promise<void>;
note?: string | null; // abaixo dos botões, quando presente

// App (estado perto de line 1021, junto dos estados de membership):
const [verifyNote, setVerifyNote] = useState<string | null>(null);
const verifyThenRefresh = async (): Promise<void> => {
  const result = await verifySubscription(membership?.restaurant.id);
  setVerifyNote(result.outcome === "ativo" ? null : result.message);
  refreshMembership();
};
// efeito limpa a nota quando destrói: if (!subscriptionBlocked) setVerifyNote(null)
```

**Passos (test-first na suite do gate):**
1. Testes novos em `SubscriptionGate.test.tsx` (helper `renderGate(state, extra?: Partial<Props>)`).
2. `SubscriptionGate.tsx`:
   - Props + `note` renderizado como `<p role="status">` logo abaixo do botão "Já fiz o
     pagamento", antes da linha "Pagamento via Mercado Pago" (estilo texto do corpo:
     `mt-3 text-center text-[12.5px] leading-5 text-[#617460]`).
   - Substituir o `useEffect` do timer (linhas 72-76) por handler async:
     ```tsx
     const handleVerify = async () => {
       setChecking(true);
       const started = Date.now();
       try { await onRefresh(); } catch { /* falha não destrava sozinha */ }
       finally {
         const remaining = Math.max(0, 1500 - (Date.now() - started));
         if (remaining > 0) await new Promise((r) => window.setTimeout(r, remaining));
         setChecking(false);
       }
     };
     ```
     `onClick={handleVerify}` (o `disabled={checking}` já existe; `setChecking(true)` é
     síncrono → o teste atual de spinner continua passando sem alteração).
   - Remover import/uso do `useEffect` se ficar sem uso (usar `useRef` não é necessário aqui).
3. `App.tsx`:
   - Estado `verifyNote`, `verifyThenRefresh`, efeito de limpeza - todos junto de
     `refreshMembership` (line 1028), **antes** dos returns condicionais (regra dos hooks).
   - Adicionar `verifySubscription` ao import existente de `./lib/realdata` (lines 64-72).
   - Nos **dois** pontos de render do gate (lines 1609-1615 e 1688-1694):
     `onRefresh={verifyThenRefresh}` e `note={verifyNote}`.

**Testes (novos, 2 - os 5 existentes permanecem, inclusive o de spinner):**
- "'Já fiz o pagamento' espera a promise e os 1500ms antes de liberar o botão":
  `onRefresh` com promise deferida (`new Promise` + `resolve` externo) → após clicar,
  botão segue "Verificando..." → `resolve()` → `waitFor(... "Já fiz o pagamento"
  enabled, { timeout: 3000 })` (espera real de ~1.5s).
- "nota da verificação aparece abaixo dos botões" (+ caso sem `note` → `queryByText` nulo),
  usando a copy real ("Pagamento em processamento. A ativação pode levar alguns minutos.").

**Verify:** `pnpm test` + `pnpm typecheck`.
**Commit:** `feat(assinatura): gate verifica pagamento antes de reler (promise + note)`

---

## Task 5 - Banner de retorno dinâmico (`PublicSite`)

**Arquivos:** `src/PublicSite.tsx`.

**Interface local:**

```ts
type VerifyBanner =
  | null                                          // sem sessão (ou retorno não-retorno)
  | { phase: "verificando" }
  | { phase: "pronto"; outcome: VerifyOutcome };
```

**Passos:**
1. Imports: `useEffect`, `useRef` (junto do `useState`), `verifySubscription` de
   `./lib/realdata`, `VerifyOutcome`/`verifyMessage`/`verifyTone` de `./lib/subscription`,
   `useSession` já está importado (line 30).
2. Depois de `checkoutReturn` (line 1407) e **antes** do early return de `realMenuSlug`
   (line 1411) - todos os hooks aqui:
   - `const { session, ready: sessionReady } = useSession();`
   - `const [banner, setBanner] = useState<VerifyBanner>(() =>
     checkoutReturn === "retorno" ? { phase: "verificando" } : null);` (inicializador lazy).
   - `const autoVerifyStarted = useRef(false);` + efeito:
     ```tsx
     useEffect(() => {
       if (checkoutReturn !== "retorno" || !sessionReady) return;
       if (!session) { setBanner(null); return; }        // sem sessão → texto estático de hoje
       if (autoVerifyStarted.current) return;            // StrictMode/dupla montagem → 1 chamada
       autoVerifyStarted.current = true;
       setBanner({ phase: "verificando" });
       void verifySubscription().then((r) =>               // modo "all" (sem restaurantId)
         setBanner({ phase: "pronto", outcome: r.outcome }));
     }, [checkoutReturn, sessionReady, session]);
     ```
3. Substituir o bloco do banner (lines 1507-1515) por conteúdo dinâmico:
   - texto: `null` → copy estática atual ("Pagamento aprovado! Sua assinatura está ativa.
     Se o painel ainda mostrar o teste, recarregue a página."); `verificando` →
     "Confirmando seu pagamento com o Mercado Pago…"; `pronto` → `verifyMessage(outcome)`.
   - tom: `banner && verifyTone(outcome)` quando `pronto`; `null`/`verificando` → tom
     success (hoje verde). Tom error = `border-[#f0d6c9] bg-[#fff1ed] text-[#ba604d]`
     (espelha o `checkoutError` do Settings com a borda do banner atual).

**Sem teste novo** (sem harness de `PublicSite`; contrato coberto na Task 1).
**Verify:** `pnpm typecheck` + `pnpm test` + check manual no dev server:
`http://localhost:8443/planos?assinatura=retorno` → banner mostra "Confirmando…"; com
sessão aberta e função ainda não publicada → mensagem de 404 ("A verificação ainda não
foi publicada…"); **no Network do devtools, exatamente 1 chamada** (guard do StrictMode).
**Commit:** `feat(planos): banner de retorno do checkout vira estado dinamico`

---

## Task 6 - Botão "Verificar pagamento" (`Settings`)

**Arquivos:** `src/Settings.tsx`.

**Passos:**
1. Import `verifySubscription` no import existente de `./lib/realdata` (line 25);
   `verifyTone` de `./lib/subscription` (junto do `subscriptionState` já importado).
2. Estados junto de `checkoutBusy`/`checkoutError` (lines 111-112):
   `verifyBusy: boolean` e `verifyNote: { message: string; tone: "success" | "error" } | null`.
3. Handler `runVerify` (molde `startCheckout` line 127): `setVerifyBusy(true)`,
   `verifySubscription(restaurant.id)` → `setVerifyNote({ message: result.message,
   tone: verifyTone(result.outcome) })` → `refreshMembership()` → `finally` limpa o busy.
4. JSX:
   - Nota: logo após o bloco `checkoutError` (line 395-399), `<p role="status">` com tom
     da nota (success: `bg-[#edf7e9] text-[#3e774a]`; error: `bg-[#fff1ed] text-[#ba604d]`;
     mesmo padding do `checkoutError`).
   - Botão dentro do flex row (lines 401-427), **depois** de "Ver planos", condicionado
     a `subState !== "ativo"`: `className="btn-secondary"`, `disabled={verifyBusy}`,
     label `verifyBusy ? "Verificando..." : "Verificar pagamento"`.

**Sem teste novo** (sem suite de `Settings`; contrato puro coberto na Task 1, fluxo
espelha o gate já testado).
**Verify:** `pnpm typecheck` + `pnpm test` + check manual: Configurações → card
Assinatura (estado trial) → clicar → mostra nota (404 até publicar a função) e o card
não trava.
**Commit:** `feat(assinatura): botao Verificar pagamento no Settings`

---

## Task 7 - Exceção de localhost no `backUrl` (commit separado - spec §7)

**Arquivos:** `supabase/functions/_shared/backurl.ts` (novo),
`supabase/functions/plans-checkout/index.ts`, `src/lib/backurl.test.ts` (novo),
`PUBLICACAO.md`.

**Interface:**

```ts
// supabase/functions/_shared/backurl.ts (função pura, sem Deno - importável pelos dois lados)
export function isAllowedCheckoutBackUrl(url: string): boolean {
  if (/^https:\/\/[^\s]+\/planos(\?|$)/.test(url)) return true;      // produção (comportamento atual mantido)
  return /^http:\/\/localhost(:\d+)?\/planos(\?|$)/.test(url);        // dev (qualquer porta)
}
```

**Passos (test-first):**
1. Testes em `src/lib/backurl.test.ts` importando
   `../../supabase/functions/_shared/backurl.ts` (o tsconfig resolve via `allowImportingTsExtensions`;
   o vitest só descobre testes em `src/`, por isso o teste mora em `src/`).
2. Criar `supabase/functions/_shared/backurl.ts` (comentário: extraído para teste +
   `http://` só para localhost - MP pode se recusar a redirecionar em produção, ver §7 da spec).
3. `plans-checkout/index.ts`: import relativo `../_shared/backurl.ts` e trocar a regex da
   linha 137 por `if (!isAllowedCheckoutBackUrl(backUrl))`.
4. `PUBLICACAO.md`: nota de **re-deploy** de `plans-checkout` (mudou o backUrl, verify-jwt mantido).

**Testes (novos, ~7):**
- `https://app.example.com/planos?assinatura=retorno` → true
- `https://app.example.com/planos` → true
- `http://localhost:8443/planos?assinatura=retorno` → true
- `http://localhost/planos` (sem porta) → true
- `http://localhost:8443/cadastro` → false (outra rota)
- `http://example.com/planos` → false (http arbitrário continua recusado)
- `ftp://x/planos` → false

**Verify:** `pnpm test` + validação sintática do checkout com o import relativo:
`npx tsc --noEmit --skipLibCheck --target esnext --module esnext --moduleResolution bundler --allowImportingTsExtensions supabase/functions/plans-checkout/index.ts supabase/functions/_shared/backurl.ts`
→ somente `TS2304` (Deno) e `TS2307`/`TS2792` (jsr:) - probe já verificado com o webhook.
**Commit:** `feat(checkout): aceita backUrl de localhost em dev (funcao pura testada)`

---

## Task 8 - Pipeline verde final

**Passos:**
1. `pnpm typecheck`
2. `pnpm test` (total esperado: 81 pré-existentes + ~35 novos ≈ 116)
3. `npx oxfmt --check src vite.config.ts vitest.config.ts index.html`
   (se reclamar: `pnpm format` e repetir)
4. `pnpm build`
5. Conferir `git status` - só arquivos do escopo; commit só se houver ajustes.

**Commit (se houver ajustes):** `chore(assinatura): formatacao pos-implementacao`

---

## Review Focus (falhas mais prováveis × teste que prende)

1. **Janela do throttle errada** (relógio/teste, fronteira dos 60s, storage corrompido
   travando pra sempre) → `describe("canVerify")`, Task 1 - 6 casos de fronteira.
2. **Mensagem de erro errada por status** (409 "homologação" vs 502 vs 404 - contrato §4
   é string literal) → `describe("verifyMessage")`, Task 1 - 7 casos de `erro`.
3. **Resultado `all` com status mistos** (uma loja ativa + outra pendente → qual outcome?)
   → `describe("verifyResultOutcome")`, Task 1 - casos mistos.
4. **Gate preso em "Verificando..."** (promise lenta/rejeitada nunca liberar o botão)
   → teste deferido + `waitFor(timeout: 3000)`, Task 4; `catch` no handler prende o fluxo.
5. **Regressão do `backUrl`** (quebrar o https de produção ou deixar http arbitrário
   passar) → `src/lib/backurl.test.ts`, Task 7 - 4 positivos/3 negativos.

## Fora do escopo deste plano (dependem do usuário - checklist `PUBLICACAO.md`)

- Deploy: `plans-verify` (verify-jwt mantido) + re-deploy de `plans-checkout`.
- `private.platform_secrets.mp_access_token` preenchido; webhook do MP registrado.
- Migração `16_qr_segredo_mesa.sql` no SQL Editor + regeneração dos QRs.
- Teste empírico do retorno `http://` do MP (ressalva §7 da spec).
