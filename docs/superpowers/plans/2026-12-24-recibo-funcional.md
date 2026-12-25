# Recibo Funcional — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Todo recebimento (fechação ou parcela) emite, automaticamente, um recibo numerado e guardado com dados do emitente, reimprimível nos 3 formatos (térmico 58/80 mm, PDF A4, compartilhar) a partir do Fechamento e do Financeiro.

**Architecture:** Tabela `receipts` com snapshot jsonb imutável (Abordagem A do spec), numeração atômica via RPC `private.issue_receipt` (contador `receipt_seq` + `unique(restaurant_id, number)`), emissão best-effort **awaited** dentro de `closeBill`/`registerPayment` (pagamento nunca falha por causa do recibo). Emitente em `restaurants.issuer` (jsonb, padrão `theme`). Documentos: `receipt.ts` (térmico) + `receiptA4.ts` (jsPDF + Web Share). UI: componente compartilhado `ReceiptActions.tsx` consumido pela nova aba "Recibos" do Fechamento, pela tela pós-pagamento e pela lista do Financeiro.

**Tech Stack:** React 19 + Vite + Tailwind v4, Supabase (Postgres/RPC/RLS), jsPDF, pgTAP (CI `db-tests`), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-24-recibo-funcional-design.md`

## Global Constraints

- UI e copy em **pt-BR**; toasts via `friendlyError/toast` (`src/lib/toast.ts`) já existentes.
- Strings com apóstrofo em **aspas duplas** (regra AGENTS.md — quebra o build em simples).
- RPCs `private.*`: `security definer` + `set search_path = public, pg_temp` + retorno `jsonb {ok, error, …}` (convenção da migração 14 §7).
- RLS de leitura: `private.is_member(restaurant_id)` (padrão `bills_select`, migração 01:549). Sem policy de escrita para o cliente — insert só pela RPC.
- Migração sequencial: **41** (39_cancelamento e 40_rota já ocupados por WIP untracked da árvore); teste pgTAP **25** (`supabase/tests/25_recibos.sql` — 19_waiter_calls já existe). `pnpm test:db` exige Docker; sem ele o job `db-tests` do CI valida.
- Documentos **não dependem de canvas** (A4 = jsPDF vetorial); térmico segue `printReceipt` (janela popup).
- Largura do papel térmico reusa `restaurants.print_settings.paperWidth` (migração 10, via `fetchPrintSettings(restaurantId)`) — nada de estado local nem preferência nova.
- Recibo **imutável**: sem UPDATE/DELETE para o cliente; correção é novo recibo.
- Antes de cada commit: `pnpm typecheck` + `pnpm test` verdes (suíte atual: **412 testes**) e `pnpm format` sem diffs.
- Payload do recibo (jsonb) é o `ReceiptData` **sem** `number` e **sem** `issuedAt` — a coluna `number` e `created_at` são a fonte; leitura junta payload + coluna.

## Review Focus

- **Emissão falha durante o pagamento** (RPC fora do ar, RLS, erro de rede): pagamento precisa continuar com `receiptFailed: true` e a UI oferece "Emitir recibo". → Task 5 (teste) + Task 7 (teste).
- **Banco sem migração 41** (deploy defasado): `issue_receipt` vira `missing RPC` → recibo não sai, pagamento intacto, `receiptFailed: true`. → Task 5 (teste).
- **Conta parcialmente paga**: recibo do valor recebido com saldo pendente visível (linha no térmico e campo `remaining` no payload). → Task 3 (teste) + Task 5 (teste).
- **Duas emissões simultâneas** (dois caixas): numeração sem repetição (lock de linha + `unique`). → Task 1 (pgTAP).
- **2ª via após conta apagada/anonimizada** (`bill_id` vira `null`): recibo continua legível pelo snapshot. → Task 1 (pgTAP) + Task 5 (`fetchReceiptByBill`).

---

### Task 1: Migração 41 — tabela `receipts`, `issuer` e RPC `issue_receipt` (pgTAP)

**Files:**
- Create: `supabase/41_recibos_emitente.sql`
- Create: `supabase/tests/25_recibos.sql`

**Interfaces:**
- Produces (consumido pelas Tasks 5+):
  - Tabela `public.receipts` — colunas: `id uuid pk`, `restaurant_id uuid not null references restaurants on delete cascade`, `bill_id uuid references bills on delete set null`, `number int not null`, `amount numeric(12,2) not null`, `issued_by uuid references profiles on delete set null`, `payload jsonb not null`, `created_at timestamptz not null default now()`, `unique (restaurant_id, number)`.
  - `restaurants.issuer jsonb not null default '{}'::jsonb` e `restaurants.receipt_seq integer not null default 0`.
  - RPC `private.issue_receipt(p_bill_id uuid, p_amount numeric, p_payload jsonb)` → `jsonb {ok: true, id, number}` ou `{ok: false, error}`.

- [x] **Step 1: Escrever o pgTAP falho (`supabase/tests/25_recibos.sql`)**

Molde do `supabase/tests/13_caixa.sql` (seed com `auth.users` + trigger, `set local role authenticated` + `request.jwt.claims`). `select plan(7)` cobrindo:
1. dono (membro) chama `private.issue_receipt` para uma `bills` quitada seedada → `ok = true` e `number = 1`;
2. segunda emissão (mesma conta ou outra) → `number = 2` (sequencial);
3. usuário fora da equipe → `ok = false` e `error = 'forbidden'`;
4. insert direto (`insert into public.receipts …`) como membro → falha (sem policy de escrita);
5. select de membro retorna a linha; select do usuário forreta retorna 0 linhas;
6. apagar a `bills` (delete) deixa o recibo de pé com `bill_id` null (2ª via pelo snapshot);
7. `restaurants.issuer` default `'{}'` e `receipt_seq` default 0 após a migração (colunas novas com defaults).

UUIDs no padrão da casa (`d1900000-…`, `a1900000-…`). Rodar: `pnpm test:db`.
Esperado: FALHA (tabela/função não existem). Sem Docker locally, o job `db-tests` do CI valida — seguir para o próximo step mesmo assim.

- [x] **Step 2: Escrever `supabase/41_recibos_emitente.sql`**

- DDL das duas colunas em `restaurants` e da tabela `receipts` + 2 índices (`receipts_restaurant_created_idx (restaurant_id, created_at desc)` e `receipts_bill_idx (bill_id)`), tudo com `if not exists` (padrão das migrations).
- `alter table public.receipts enable row level security;` + `create policy receipts_select on public.receipts for select to authenticated using (private.is_member(restaurant_id));` (copiar o molde de `bills_select`).
- RPC:
```sql
create or replace function private.issue_receipt(
  p_bill_id uuid, p_amount numeric, p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
-- valida: private.is_member(v_restaurant_id) senão {ok:false,error:'forbidden'}
-- update restaurants set receipt_seq = receipt_seq + 1 where id = v_restaurant_id returning receipt_seq
-- insert into receipts (restaurant_id, bill_id, number, amount, issued_by, payload)
--   values (v_restaurant_id, p_bill_id, v_seq, p_amount, auth.uid(), p_payload) returning id
-- {ok:true, id, number}; grant execute to authenticated;
$$;
```
`restaurant_id` é derivado da conta (`select restaurant_id from bills where id = p_bill_id` — conta inexistente → `{ok:false, error:'bill_not_found'}`). Comentários header no estilo das migrations anteriores (o que cria, por quê, como testar).

- [x] **Step 3: Rodar `pnpm test:db` (ou confirmar que o CI valida)**

Esperado: pgTAP verde. **Execução: `pnpm test:db` local verde — 26 arquivos / 421 testes** (9 asserções em 25_recibos — o plano original contava 7 itens, mas os itens 5 e 7 têm dois testes cada). Ajustes descobertos no run: (a) faltava `grant select on public.receipts to authenticated` (molde da migração 23); (b) `throws_ok` de 3 args no pgTAP trata o 3º como expected_msg — usar 4 args com `NULL`; (c) numeração: 39/40 já ocupados por WIP untracked (cancelamento/rota) e 19_waiter_calls existia — recibo ficou com **41/25**; (d) o teste WIP `23_cancelamento_pedidos.sql` tinha UUID inválido (`q23…` em coluna uuid) e leitura de pedido como anon barrada pela RLS — corrigido em commit separado.

- [x] **Step 4: Commit**

```bash
git add supabase/41_recibos_emitente.sql supabase/tests/25_recibos.sql
git commit -m "feat(db): migração 41 — tabela receipts, issuer e RPC issue_receipt (pgTAP)"
```

---

### Task 2: `src/lib/issuer.ts` — tipo, normalização e validação de documento

**Files:**
- Create: `src/lib/issuer.ts`
- Test: `src/lib/issuer.test.ts`

**Interfaces:**
- Produces (consumido pelas Tasks 3/5/9):
```ts
export type IssuerDocType = "cnpj" | "cpf";
export type Issuer = {
  razaoSocial: string; docType: IssuerDocType; documento: string; ie: string;
  rua: string; numero: string; complemento: string; bairro: string;
  cep: string; cidade: string; uf: string; telefone: string;
};
export const DEFAULT_ISSUER: Issuer;               // tudo "" exceto docType "cnpj"
export function normalizeIssuer(raw: unknown): Issuer; // whitelist de strings; docType fora do whitelist → "cnpj"
export function isValidDocumento(docType: IssuerDocType, value: string): boolean; // dígitos verificadores; "" = false
export function formatDocumento(docType: IssuerDocType, value: string): string;   // máscaras 00.000.000/0000-00 e 000.000.000-00
export function formatCep(value: string): string;  // 00000-000
export function isIssuerConfigured(issuer: Issuer): boolean; // documento (só dígitos) não vazio
export function issuerHeaderLines(issuer: Issuer, restaurantName: string, width: number): string[]; // linhas de cabeçalho p/ buildReceipt (razão social/nome, doc, endereço+fone; vazio se nem nome)
```

- [ ] **Step 1: Escrever os testes falhos (`src/lib/issuer.test.ts`)**

Casos exatos:
- `normalizeIssuer(null)` / `normalizeIssuer({})` → `DEFAULT_ISSUER`;
- `normalizeIssuer({ razaoSocial: 42, docType: "xyz", documento: " 11.222.333/0001-81 " })` → `{ ...DEFAULT_ISSUER, docType: "cnpj", documento: "11.222.333/0001-81" }` (número vira string com trim; número/objeto viram "");
- `isValidDocumento("cnpj", "11.222.333/0001-81")` → `true`; `isValidDocumento("cnpj", "11.222.333/0001-80")` → `false`; `isValidDocumento("cpf", "111.444.777-35")` → `true`; `isValidDocumento("cpf", "123.456.789-09")` → `true`; `isValidDocumento("cpf", "111.111.111-11")` → `false`; `isValidDocumento("cpf", "123.456.789-00")` → `false`; `isValidDocumento("cnpj", "00.000.000/0000-00")` → `false` (sequências repetidas são inválidas); (obs.: o CPF `529.993.467.25` pinado no rascunho do plano NÃO passa nos dígitos verificadores — substituído por valores conferidos);
- `formatDocumento("cnpj", "11222333000181")` → `"11.222.333/0001-81"`; `formatDocumento("cpf", "11144477735")` → `"111.444.777-35"`;
- `formatCep("01310100")` → `"01310-100"`;
- `isIssuerConfigured({ ...DEFAULT_ISSUER, documento: "11.222.333/0001-81" })` → `true`; `DEFAULT_ISSUER` → `false`;
- `issuerHeaderLines` com emitente configurado contém razão social e documento; sem emitente mas com `restaurantName` contém o nome em caixa alta; tudo vazio → `[]`.

Rodar: `pnpm vitest run src/lib/issuer.test.ts` → FAIL (módulo não existe).

- [ ] **Step 2: Implementar `src/lib/issuer.ts`**

Validação com dígitos verificadores padrão (CNPJ: 12/14 dígitos, dois módulos; CPF: 11 dígitos, rejeita sequências repetidas). Normalização: só `string` vira valor, demais campos viram `""`, `documento`/`cep` com trim. Sem dependências externas.

- [ ] **Step 3: Rodar testes → PASS; `pnpm typecheck` limpo; `pnpm format`**

- [ ] **Step 4: Commit**

```bash
git add src/lib/issuer.ts src/lib/issuer.test.ts
git commit -m "feat(recibo): issuer — tipo, normalização e validação CNPJ/CPF"
```

---

### Task 3: `receipt.ts` — emitente, número, saldo pendente e aviso no térmico

**Files:**
- Modify: `src/lib/receipt.ts`
- Test: `src/lib/receipt.test.ts`

**Interfaces:**
- Consumes: `Issuer`, `isIssuerConfigured`, `issuerHeaderLines` (Task 2).
- Produces (consumido pelas Tasks 4/5/6/7/8):
  - `ReceiptData` ganha campos opcionais: `issuer?: Issuer | null; number?: number | null; remaining?: number | null;` (mesmo tipo vira o payload jsonb guardado);
  - `buildReceipt(data, columns?)` e `printReceipt(data, { paperWidth })` mantêm assinatura.

- [x] **Step 1: Escrever os testes falhos (acrescentar em `src/lib/receipt.test.ts`)**

Com o `base` já existente:
- `{ ...base, issuer: { ...DEFAULT_ISSUER, razaoSocial: "Casa do Pátio LTDA", documento: "11.222.333/0001-81", rua: "Rua das Flores", numero: "10", bairro: "Centro", cidade: "São Paulo", uf: "SP" } }` → texto contém `"CASA DO PÁTIO LTDA"`, `"11.222.333/0001-81"`, `"Rua das Flores"`;
- `{ ...base, number: 12 }` → contém `"RECIBO nº 000012"`;
- `{ ...base, number: 7 }` sem issuer → contém `"RECIBO nº 000007"` e `"configure os dados do emitente"` (case-insensitive);
- `{ ...base, remaining: 30 }` → contém `"Saldo pendente"` e `"R$ 30,00"` (ou o formato `money()` do projeto); `{ ...base, remaining: 0 }` → NÃO contém "Saldo pendente";
- todo recibo (com e sem emitente) contém `"Documento sem valor fiscal"`;
- largura 58 continua respeitada: `buildReceipt({ ...base, issuer, number: 1 }, 32).every(l => l.length <= 32)` → `true`.

Rodar: `pnpm vitest run src/lib/receipt.test.ts` → FAIL.

- [x] **Step 2: Implementar em `src/lib/receipt.ts`**

- Importar `isIssuerConfigured`, `issuerHeaderLines` (e o tipo `Issuer`) de `./issuer`;
- `buildReceipt`: primeira linha do header vem de `issuerHeaderLines(normalizeIssuer(data.issuer), data.restaurantName, width)` (normalize segura snapshot incompleto); depois a linha central `` `RECIBO nº ${String(data.number).padStart(6, "0")}` `` (quando `number` ausente/0, omitir a linha do nº — recibo antigo/sem coluna); após o bloco de pagamentos, se `remaining > 0`, linha `leftRight("Saldo pendente", money(remaining))`; antes do "Obrigado!", linha central `"Documento sem valor fiscal"`. Se emitente não configurado, `issuerHeaderLines` já emite o aviso de configuração (Task 2). **Detalhe de fonte:** usar `nº` (ordinal U+00BA, presente em WinAnsi — fonte padrão do jsPDF — e no Courier), nunca `№` (U+2116, fora de WinAnsi — viraria quadrado no PDF); alínea do estilo da casa ("Lei nº", `PublicSite.tsx`).

- [x] **Step 3: Rodar testes → PASS (os 6 existentes continuam verdes); `pnpm typecheck`; `pnpm format`**

  Obs. da execução: `receipt.test.ts` 12/12 verde e suíte cheia 437/437. `pnpm typecheck` vermelho por **WIP externo em edição** (não desta task): `App.tsx:2539` passa `deliveryOrders` para `<Cashier>` que a refatoração em curso ("P3: delivery saiu do Caixa") está removendo dos props — único erro do tsc; nenhum arquivo deste plano tem erro. Commit feito só com os arquivos do recibo.

- [x] **Step 4: Commit**

```bash
git add src/lib/receipt.ts src/lib/receipt.test.ts
git commit -m "feat(recibo): térmico com emitente, número, saldo pendente e aviso fiscal"
```

---

### Task 4: `receiptA4.ts` — PDF A4, download e Web Share

**Files:**
- Create: `src/lib/receiptA4.ts`
- Test: `src/lib/receiptA4.test.ts`

**Interfaces:**
- Consumes: `ReceiptData` (Task 3), `jsPDF` (já é dependência — `menuPdf.ts`).
- Produces (consumido pelas Tasks 6/7/8):
```ts
export function buildReceiptA4(data: ReceiptData): jsPDF;              // nunca lança
export function downloadReceiptPdf(pdf: jsPDF, filename: string): void;
export function shareReceiptPdf(pdf: jsPDF, filename: string): Promise<boolean>; // true = compartilhou; false = caiu no download
```

- [x] **Step 1: Escrever os testes falhos (`src/lib/receiptA4.test.ts`)**

- `expect(() => buildReceiptA4(base)).not.toThrow()` e `pdf.output("arraybuffer").byteLength > 0` (jsPDF headless funciona em jsdom — padrão `menuPdf.test.ts`);
- idem `{ ...base, issuer: …, number: 12, remaining: 30 }` → não lança;
- `shareReceiptPdf`: sem `navigator.share` no ambiente → resolve `false` e chama download (mockar `downloadReceiptPdf` via `vi.spyOn` não dá no mesmo módulo — extrair download para spy de `URL.createObjectURL`/`a.click`, OU simplesmente asserir que resolve `false` sem lançar); com `navigator.share` + `canShare` mockados (`vi.stubGlobal`) → resolve `true` e `share` foi chamado com `files`;
- `downloadReceiptPdf` não lança em jsdom (mock de `URL.createObjectURL`/`revokeObjectURL` se necessário).

Rodar: `pnpm vitest run src/lib/receiptA4.test.ts` → FAIL.

- [x] **Step 2: Implementar `src/lib/receiptA4.ts`**

- `buildReceiptA4`: A4 (`new jsPDF({ unit: "mm", format: "a4" })`). Layout de cima a baixo: bloco do emitente (razão social bold 12pt; doc formatado; endereço `rua, numero - complemento, bairro - cep cidade/uf`; telefone) ou nome do restaurante quando não configurado; filete; `"RECIBO nº 000012"` bold 14pt alinhado à direita; bloco "Recebi de: {person ?? 'Consumidor final'} — Mesa {table}" (ou "Conta {billId.slice(0,8)}"); tabela de itens (Qtd / Descrição / Valor unit / Total — `splitTextToSize` para descrições longas); resumo (subtotal, taxa, desconto, gorjeta, TOTAL bold, pago, saldo pendente quando `remaining > 0`); pagamentos (método via `methodLabel` de `./closing` + valor; troco); frase "Por ser verdade, firmo o presente."; `{cidade do emitente ?? ''}, {data formatada pt-BR}` + linha de assinatura (filete de 60mm centrado com legenda); rodapé 8pt cinza: nome+doc do emitente e "Documento sem valor fiscal." Dinheiro com o `money()` de `../data`. Envolver o corpo inteiro em `try/catch` que devolve o pdf mesmo em caso de falha parcial (nunca lança).
- `downloadReceiptPdf`: `pdf.output("blob")` → `URL.createObjectURL` → `a.click()` → `revokeObjectURL` (mesmo molde de `downloadMenuPdf` em `menuPdf.ts`).
- `shareReceiptPdf`: `pdf.output("blob")` → `new File([blob], filename, { type: "application/pdf" })` → se `navigator.share` e `navigator.canShare?.({ files: [file] })` → `await navigator.share({ files: [file], title: filename })` → `true`; senão `downloadReceiptPdf` → `false`. `try/catch` em tudo (share cancelado pelo usuário não é erro — capturar e seguir com `false`… exceto `AbortError`, que devolve `false` sem download).

- [x] **Step 3: Rodar testes → PASS; `pnpm typecheck`; `pnpm format`**

  Obs. da execução: `receiptA4.test.ts` 7/7 (incl. AbortError sem download de volta e share com `File`); suíte cheia 451/451; typecheck limpo (o erro externo de `App.tsx`/`Cashier.tsx` da Task 3 sumiu — a refatoração paralela foi concluída).

- [x] **Step 4: Commit**

```bash
git add src/lib/receiptA4.ts src/lib/receiptA4.test.ts
git commit -m "feat(recibo): PDF A4 com timbrado, download e Web Share"
```

---

### Task 5: `realdata.ts` — emissão automática, leitura e gravação do emitente

**Files:**
- Modify: `src/lib/realdata.ts`
- Test: `src/lib/realdata.test.ts`

**Interfaces:**
- Consumes: Task 1 (RPC `issue_receipt`, tabela `receipts`), Task 2 (`Issuer`, `normalizeIssuer`), Task 3 (`ReceiptData`).
- Produces (consumido pelas Tasks 6/7/8/9):
```ts
// PaymentResult ganha:
//   receipt?: { id: string; number: number };
//   receiptFailed?: boolean;

export type ReceiptRow = { id: string; billId: string | null; number: number; amount: number; createdAt: string; receipt: ReceiptData };
export async function issueReceiptForBill(billId: string): Promise<{ id: string; number: number } | null>;
export async function fetchReceipts(restaurantId: string): Promise<ReceiptRow[]>;          // desc, limit 200
export async function fetchReceiptByBill(billId: string): Promise<ReceiptRow | null>;
export async function fetchIssuer(restaurantId: string): Promise<Issuer>;                  // normalizeIssuer(restaurant.issuer)
export async function updateIssuer(restaurantId: string, issuer: Issuer): Promise<string | null>; // null = ok
```
- `closeBill`/`registerPayment`/`legacyCloseBill` emitem após sucesso: `receipt: {id, number}` ou `receiptFailed: true`.

- [x] **Step 1: Escrever os testes falhos (`src/lib/realdata.test.ts`)**

Seguir o molde de mock do arquivo existente (ele já mocka o cliente supabase — confirmar com `read` antes). Casos (nomes):
- `"closeBill emite recibo e devolve número"`: RPC `close_bill` ok + `issue_receipt` ok → `result.error` null e `result.receipt?.number` é o número da RPC;
- `"falha em issue_receipt marca receiptFailed sem derrubar o pagamento"`: `issue_receipt` devolve `{ok:false}` → `error` null, `receiptFailed === true`;
- `"banco sem a migração 41 marca receiptFailed"`: RPC devolve erro "does not exist" (mesmo detector de `isMissingRpc` usado nas RPCs) → `receiptFailed === true`, `error` null;
- `"registerPayment parcial emite recibo do valor recebido"`: `register_payment` ok → `issue_receipt` chamado com `p_amount` = valor da parcela;
- `"issueReceiptForBill monta payload com itens, pagamentos e saldo"`: `fetchBillDetail`/`Items`/`Payments` seedados → `issue_receipt` recebe payload com `items`, `payments`, `remaining = total - paidAmount`;
- `"fetchReceipts normaliza linhas"`: linhas da tabela `{id, bill_id, number, amount, created_at, payload}` → `ReceiptRow` com `billId` null preservado e `receipt` = payload;
- `"updateIssuer devolve null quando ok e mensagem quando falha"`.

Rodar: `pnpm vitest run src/lib/realdata.test.ts` → FAIL (funções não existem).

- [x] **Step 2: Implementar em `src/lib/realdata.ts`**

- `issueReceiptForBill(billId)`: `fetchBillDetail` + `fetchBillItems` + `fetchBillPayments` em paralelo; se `detail` null → `null`; montar `ReceiptData` (mesma composição de `Closing.loadReceipt`: `closedAt` = último `paidAt` aprovado, `change` = soma dos trocos aprovados, `remaining = max(total - paidAmount, 0)`); buscar `fetchIssuer` do restaurante da conta — o `restaurant_id` vem de um select leve em `bills` (`select restaurant_id from bills where id = …`) — e preencher `issuer`; então `privateRpc("issue_receipt", { p_bill_id, p_amount: <amount do payload>, p_payload: receiptData })`; `data.ok === true` → `{ id, number }`, senão `null`. **Sem** `number`/`issuedAt` dentro do payload (colunas são a fonte).
- Hook: em `closeBill`, após `readPaymentResponse` com sucesso E bill presente (`result.bill.billId`) → `const receipt = await issueReceiptForBill(result.bill.billId).catch(() => null)`; anexar `receipt` ou `receiptFailed: true` ao resultado. Idem `registerPayment` (billId do input). `legacyCloseBill`: trocar o insert por `.insert({...}).select("id").single()` e emitir com o id criado. Falha de emissão **nunca** altera `error`.
- `fetchReceipts(restaurantId)`: `from("receipts").select("id, bill_id, number, amount, created_at, payload").eq("restaurant_id", …).order("created_at", {ascending:false}).limit(200)`; mapear payload via `normalizeReceiptPayload` (defensivo: payload quebrado vira `ReceiptData` mínimo com `restaurantName: ""` — recibo nunca quebra a listagem).
- `fetchReceiptByBill(billId)`: mesmo select `.eq("id", …)` via `.eq("bill_id", billId).maybeSingle()`.
- `fetchIssuer(restaurantId)` / `updateIssuer(restaurantId, issuer)`: select/update em `restaurants` (`issuer` é jsonb — gravar o objeto `Issuer` camelCase normalizado).

- [x] **Step 3: Rodar testes → PASS; suíte cheia `pnpm test` verde; `pnpm typecheck`; `pnpm format`**

  Obs. da execução: `realdata.test.ts` 24/24 (15 existentes intactos + 9 novos); suíte cheia **460/460**; typecheck limpo. **Desvios do rascunho (melhores):** (a) o mock do arquivo foi redesenhado para resultados **por tabela** (`setQueryResults`) com fallback do `maybeSingle` compartilhado — o fluxo de recibos consulta bills/bill_orders/payment_transactions/restaurants/receipts com shapes diferentes na mesma chamada, e o mock antigo (`select().eq().maybeSingle()`) não suportava `.order()/.limit()/.update()/await`; (b) `restaurant_id` foi para o `fetchBillDetail` (já chamado pela emissão) em vez de um segundo select leve em `bills` — uma query a menos; (c) `issueReceiptForBill` busca `name`+`issuer` do restaurante numa query só (inline), mantendo `fetchIssuer` exportado para a Task 9.

- [x] **Step 4: Commit**

```bash
git add src/lib/realdata.ts src/lib/realdata.test.ts
git commit -m "feat(recibo): emissão automática em closeBill/registerPayment + leitura do issuer"
```

---

### Task 6: `src/ReceiptActions.tsx` — botões e modal compartilhados

**Files:**
- Create: `src/ReceiptActions.tsx`
- Test: `src/ReceiptActions.test.tsx`

**Interfaces:**
- Consumes: Tasks 3/4 (`ReceiptData`, `printReceipt`, `buildReceiptA4`, `downloadReceiptPdf`, `shareReceiptPdf`).
- Produces (consumido pelas Tasks 7/8):
```tsx
export function ReceiptButtons({ receipt, paperWidth }: { receipt: ReceiptData; paperWidth?: 58 | 80 }): JSX.Element;
// botões: "Imprimir" (térmico, paperWidth default 80), "PDF" (download),
// "Compartilhar" (Web Share; sem suporte → download + toast)
export function ReceiptModal({ receipt, paperWidth, onClose }: { receipt: ReceiptData; paperWidth?: 58 | 80; onClose: () => void }): JSX.Element;
// modal (molde do BillDrawer: overlay + painel) com preview térmico
// (<pre> com buildReceipt) + ReceiptButtons + "Fechar"
```

- [x] **Step 1: Escrever o teste falho (`src/ReceiptActions.test.tsx`)**

Mockar `./lib/receipt` (`buildReceipt` → linhas fake, `printReceipt` → spy null) e `./lib/receiptA4` (`buildReceiptA4` → jsPDF vazio, download/share spies). Renderizar `ReceiptButtons` com `receipt` base:
- clica "Imprimir" → `printReceipt` chamado com o receipt e `paperWidth` vindo de `fetchPrintSettings` (mockar `./lib/realdata` retornando `{paperWidth: 80, autoPrint: false}`);
- clica "PDF" → `downloadReceiptPdf` chamado;
- `printReceipt` devolvendo mensagem de erro → toast de erro (mock `./lib/toast`).

Rodar: `pnpm vitest run src/ReceiptActions.test.tsx` → FAIL.

- [x] **Step 2: Implementar `src/ReceiptActions.tsx`**

- Largura do papel: `const [paperWidth] = useState<58 | 80>(80)` + `useEffect` buscando `fetchPrintSettings(restaurantId)`… **atenção**: o componente não tem `restaurantId` — receber via prop opcional `paperWidth?: 58 | 80` (chamada passa o valor) OU buscar por conta do recibo (`receipt.billId`). Decisão pinada: **prop opcional `paperWidth`** (default 80) — quem chama (Closing/Finance) já sabe a largura (vem de `fetchPrintSettings`);
- nome do arquivo: `recibo-${String(receipt.number ?? 0).padStart(6, "0")}.pdf`;
- share: `shareReceiptPdf` → `false` → toast "Compartilhamento indisponível — PDF baixado.";
- modal: copiar o esqueleto de overlay/painel do `BillDrawer` (`Closing.tsx:646-655`) — `fixed inset-0 z-[60]`, `role="dialog"`, `aria-modal`, fecha no backdrop e no botão.

- [x] **Step 3: Rodar testes → PASS; `pnpm typecheck`; `pnpm format`**

  Obs.: `ReceiptActions.test.tsx` 5/5; typecheck limpo. Desvio do rascunho: o `paperWidth` é prop opcional (default 80) — quem chama busca via `fetchPrintSettings`; o share não faz toast no fallback (o download já é o feedback, e evita toast incorreto no AbortError).

- [x] **Step 4: Commit**

```bash
git add src/ReceiptActions.tsx src/ReceiptActions.test.tsx
git commit -m "feat(recibo): ReceiptButtons + ReceiptModal compartilhados"
```

---

### Task 7: `Closing.tsx` — aba "Recibos" + tela pós-pagamento com número

**Files:**
- Modify: `src/Closing.tsx`
- Test: `src/Closing.test.tsx` (novo)

**Interfaces:**
- Consumes: Tasks 5/6 (`fetchReceipts`, `fetchReceiptByBill`, `issueReceiptForBill`, `ReceiptButtons`, `ReceiptModal`, `PaymentResult.receipt/receiptFailed`).
- Produces: `Tab` = `"contas" | "caixa" | "recibos"`; `TAB_LABELS` ganha `{ id: "recibos", label: "Recibos" }`.

- [x] **Step 1: Escrever o teste falho (`src/Closing.test.tsx`)**

Mockar `./lib/realdata` (`fetchReceipts` → uma linha fake com `number: 12, receipt: ReceiptData`), `./lib/receipt`, `./lib/receiptA4`, `./lib/toast`. Renderizar `<Closing …>` (props mínimas do `Props` existente) e:
- a aba "Recibos" existe e ao clicar mostra a linha com "RECIBO nº 000012" (ou o nº formatado) e valor;
- busca filtra por cliente (digitar nome → linha some quando não bate).
Rodar: `pnpm vitest run src/Closing.test.tsx` → FAIL.

- [x] **Step 2: Implementar `ReceiptsTab` + integração no `Closing`**

- `type Tab` e `TAB_LABELS` com a nova aba; comportamento padrão de caixa (entra no caixa) inalterado;
- `ReceiptsTab`: `fetchReceipts(restaurantId)` no mount; filtro de período (hoje/7/30 dias — select no molde do Financeiro) e busca client-side (nº, `receipt.bill.customerName`, mesa); linhas com nº formatado, data/hora (`when`-like local), cliente/mesa, `money(amount)`, emitido por… (não guardar — omitir); clique → `ReceiptModal`; empty state "Nenhum recibo ainda — todo pagamento emite um.";
- **tela pós-pagamento** (`handlePay` + bloco `receipt` em ~`:682-722`): guardar `result.receipt`/`result.receiptFailed` em estado; quando houver `receipt.number` → linha "RECIBO nº {pad6} emitido"; quando `receiptFailed` → botão **"Emitir recibo"** (`issueReceiptForBill(billId)` → sucesso atualiza o estado com o número; falha → toast);
- `loadReceipt(billId)`: primeiro tentar `fetchReceiptByBill(billId)` — se existir, usar `receiptRow.receipt` **completado com o número da linha** (é o snapshot guardado, já com emitente); senão cair no fluxo atual (`fetchBillDetail/Items/Payments` + montar `ReceiptData`) — manter compatibilidade com contas antigas;
- substituir o `<select>` de largura solto: ler `fetchPrintSettings(restaurantId).paperWidth` uma vez (estado local) e passar para `ReceiptButtons`/`printReceipt`; o seletor some (largura é do app, não do recibo).

- [x] **Step 3: Rodar testes → PASS; suíte cheia verde; `pnpm typecheck`; `pnpm format`**

  Obs.: `Closing.test.tsx` 2/2; suíte cheia **467/467**; typecheck limpo. A tela pós-pagamento (número + "Emitir recibo" + `ReceiptButtons`) e o `loadReceipt` via `fetchReceiptByBill` estão implementados; o teste cobre a aba (lista + busca), que é o caminho novo testável isoladamente.

- [x] **Step 4: Commit**

```bash
git add src/Closing.tsx src/Closing.test.tsx
git commit -m "feat(recibo): aba Recibos no Fechamento + número na tela pós-pagamento"
```

---

### Task 8: `Finance.tsx` — "Recibo" abre o guardado; emissão sob demanda

**Files:**
- Modify: `src/Finance.tsx`
- Test: `src/Finance.test.tsx` (existente — acrescentar)

**Interfaces:**
- Consumes: Tasks 5/6 (`fetchReceiptByBill`, `issueReceiptForBill`, `ReceiptModal`).

- [x] **Step 1: Escrever o teste falho (`src/Finance.test.tsx`)**

Mockar `./lib/realdata` acrescentando `fetchReceiptByBill` (vi.fn(async () => null)) e `issueReceiptForBill`. Na lista "Contas do período": conta sem recibo mostra botão **"Emitir recibo"**; clicar → `issueReceiptForBill` chamado com o id da conta; com recibo disponível (mock retornando linha) → abre modal (testar pelo menos que `printReceipt` NÃO é mais chamado diretamente — o modal assume).
Rodar: `pnpm vitest run src/Finance.test.tsx` → FAIL.

- [x] **Step 2: Implementar em `Finance.tsx`**

- `reprint(bill)` vira `openReceipt(bill)`: `fetchReceiptByBill(bill.id)` → payload → estado `receiptModal: ReceiptData` → `ReceiptModal`; sem recibo → botão "Emitir recibo" → `issueReceiptForBill(bill.id)` → buscar de novo → abrir modal; falha → toast;
- remover o fluxo local de `printReceipt`/`fetchBill*` da lista (o modal/impressão mora em `ReceiptActions`); manter o select de largura **fora** — `fetchPrintSettings(restaurantId).paperWidth` passa para o modal/botões;
- contas canceladas seguem sem recibo (comportamento atual preservado).

- [x] **Step 3: Rodar testes → PASS; suíte cheia verde; `pnpm typecheck`; `pnpm format`**

  Obs.: `Finance.test.tsx` **criado do zero** (o plano assumia que existia — não existia): 2/2; suíte cheia **469/469**; typecheck limpo. Desvio do rascunho: a lista usa `fetchReceipts` (um map conta→recibo) para rotular o botão ("Recibo" vs "Emitir recibo") em vez de `fetchReceiptByBill` por clique; `fetchReceiptByBill` é usado após emitir. Contas canceladas não renderizam botão (seguem sem recibo).

- [x] **Step 4: Commit**

```bash
git add src/Finance.tsx src/Finance.test.tsx
git commit -m "feat(recibo): Financeiro reimprime pelo recibo guardado com emissão sob demanda"
```

---

### Task 9: Config de emitente — card na aba Pagamentos + cadeia de select + App

**Files:**
- Modify: `src/Operations.tsx` (props do Manager + card na aba "payments")
- Modify: `src/App.tsx` (thread de `issuer`/`onIssuer`)
- Modify: `src/lib/auth.ts` (`Restaurant.issuer` + degrau da cadeia)
- Test: `src/Operations.test.tsx` (acrescentar)

**Interfaces:**
- Consumes: Tasks 2/5 (`Issuer`, `normalizeIssuer`, `isValidDocumento`, `formatDocumento`, `issuerHeaderLines`, `updateIssuer`).
- Produces: `Manager` props += `issuer?: Issuer | null; onIssuer?: (next: Issuer) => Promise<string | null>`; `Restaurant.issuer: Issuer` (sempre normalizado).

- [x] **Step 1: Escrever o teste falho (`src/Operations.test.tsx`)**

Renderizar `<Manager … issuer={{...DEFAULT_ISSUER, razaoSocial: "X LTDA"}} onIssuer={vi.fn(async () => null)} …>`; abrir a aba Pagamentos; o card "Dados do emitente (recibo)" aparece com a razão social no campo; alterar e salvar → `onIssuer` chamado com o objeto alterado. Rodar: `pnpm vitest run src/Operations.test.tsx` → FAIL.

- [x] **Step 2: Implementar**

- `src/lib/auth.ts`: `Restaurant` += `issuer: Issuer`; `normalizeRestaurant` += `issuer: normalizeIssuer(row.issuer)`; cadeia de select: novo degrau `MEMBER_BRAND_ISSUER = ${MEMBER_BRAND_SOCIAL}, issuer` no topo de `fetchMembership` (banco sem a 41 perde só o emitente — default vazio, fail-open idêntico ao padrão `print_settings`/`cep`);
- `src/Operations.tsx`: props novas; draft `issuerDraft` (molde de `payDraft`: estado local + `useEffect` de sync + botão salvar com notice "Dados do emitente salvos."); card **"Dados do emitente (recibo)"** na aba `"payments"` (depois das seções de taxa/gorjeta): razão social, tipo doc (select CNPJ/CPF), documento (input + máscara ao blur via `formatDocumento` + aviso vermelho quando `!isValidDocumento` e não vazio), IE, rua/número/complemento/bairro, CEP (máscara `formatCep`), cidade, UF (select 2 letras), telefone; **preview ao vivo** do cabeçalho (`issuerHeaderLines(issuerDraft, restaurantName, 48).join("\n")` num `<pre>`);
- `src/App.tsx`: `onIssuer` handler no molde de `onPaymentConfig` — `updateIssuer(restaurant.id, next)` → erro → toast; ok → recarregar membership (o valor volta do banco); passar `issuer={restaurant.issuer}` + `onIssuer` ao `<Manager>`.

- [x] **Step 3: Rodar testes → PASS; suíte cheia verde; `pnpm typecheck`; `pnpm format`**

  Obs.: `Operations.test.tsx` 10/10 (9 existentes + 1 do emitente); suíte cheia **470/470**; typecheck limpo. `MenuStudio.test.tsx` é **flake intermitente pré-existente** (teste pesado do WIP de tema, ~12s isolado, estoura o timeout default de 5s sob carga paralela; passa na maioria dos runs) — não relacionado ao recibo.

- [x] **Step 4: Commit**

```bash
git add src/Operations.tsx src/Operations.test.tsx src/App.tsx src/lib/auth.ts
git commit -m "feat(recibo): config do emitente com preview + cadeia de select (migração 41)"
```

---

### Task 10: Varredura final e verificação manual

**Files:**
- Modify: (nenhum esperado — a menos que o format toque algo)

- [x] **Step 1: Qualidade**

Run: `pnpm typecheck` → **limpo**. Run: `pnpm test` → **46 arquivos / 470 testes verdes**. Run: `pnpm format` → rodado. `git status`: nenhum arquivo do recibo pendente (Tasks 1-9 commitadas); o que aparece é WIP de outras sessões (theme/TV/profile/menuPdf/etc.), intocado. Obs.: `MenuStudio.test.tsx` é flake intermitente pré-existente (pesado sob carga paralela; passa na maioria dos runs — neste varreu 470/470).

- [ ] **Step 2: Migração aplicada (ação do dono)**

Aplicar `supabase/41_recibos_emitente.sql` no Supabase Dashboard (mesmo pendente das migrations 37-40 — todas untracked/sem aplicar). Sem a 41: a emissão cai em `receiptFailed` (degradação documentada — pagamento ok, botão "Emitir recibo") e a aba Recibos mostra empty state. Não há como aplicar de fora (sem acesso ao projeto de produção).

- [ ] **Step 3: Verificação manual no dev server (porta 8443 — ação do dono)**

Checklist (reportar ao dono):
1. Fechar uma conta (dinheiro com troco) → tela pós-pagamento mostra "RECIBO nº 000001 emitido";
2. Térmico sai com emitente (após configurar no card), nº e "Documento sem valor fiscal";
3. PDF A4 baixa com timbrado; Compartilhar no celular abre o sheet (desktop → download + toast);
4. Parcela parcial → recibo do valor recebido com "Saldo pendente";
5. Aba "Recibos" do Fechamento: busca por nº/cliente funciona; modal reimprime nos 3 formatos;
6. Financeiro: "Recibo" abre o guardado; conta antiga (sem recibo) → "Emitir recibo" emite e abre;
7. Caixa (perfil caixa): aba Recibos visível;Financeiro continua invisível para ele;
8. Banco sem a migração 41 (se der para simular): pagamento ok + toast de falha + botão "Emitir recibo".

- [x] **Step 4: Commit final**

Nada a commitar: os arquivos do recibo já estão commitados (Tasks 1-9) e o `format` não os alterou. **Não** usar `git add -A` — varreria o WIP de outras sessões (theme/TV/profile/menuPdf/etc.) junto.
