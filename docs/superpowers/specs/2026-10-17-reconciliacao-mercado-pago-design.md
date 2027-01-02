# Reconciliação do Mercado Pago - Design

Data: 2026-10-17
Status: **aprovado em design (2026-10-17)** - pronto para implementação
Companheiros: `docs/superpowers/specs/2026-10-07-producao-100-implementacao.md` (Fase 4/T7),
`PUBLICACAO.md` (checklist de deploy), `supabase/15_plano_checkout.sql` (RPC idempotente)
Decisões do usuário: **gatilho sob demanda** (sem job de fundo), **throttle no cliente**,
**abordagem A - edge function dedicada `plans-verify`**

---

## Problema

Hoje o webhook é a **única** fonte que move `restaurants.status` depois do pagamento da
assinatura. Se o webhook não chegar (MP fora do ar, endpoint não publicado, rede, evento
perdido), o cliente **paga e continua bloqueado para sempre**:

- O botão "Já fiz o pagamento" do `SubscriptionGate` só chama `refreshMembership()` -
  relê o banco, que continua com o status antigo. Loja presa no gate sem saída.
- O banner de retorno do checkout (`/planos?assinatura=retorno`) é texto morto: diz
  "recarregue a página", o que não resolve nada se o webhook não chegou.
- Não existe nenhum outro caminho que consulte a API do Mercado Pago sob demanda.

As duas revisões externas (2026-10) recomendaram reconciliar por polling - webhook vira
otimização de latência, não fonte da verdade única.

## Escopo

**Entra:** edge function `plans-verify`; helper `verifySubscription()` no front com
throttle de 60s; ligação nos 3 pontos de dor (gate, retorno do checkout, Settings);
estado dinâmico no banner de retorno; testes do throttle/mensagens/gate;
**exceção de localhost no `backUrl`** do `plans-checkout` (seção 7).

**Não entra:** job de fundo (pg_cron/pg_net - descartado: assíncrono, intestável sem
Docker, exatamente o motivo do descarte do pgTAP); migração nova; segredo novo;
qualquer alteração no webhook ou na RPC `register_plan_payment`.

---

## 1. Arquitetura

```
Gate "Já fiz o pagamento" ─┐
/planos?assinatura=retorno ─┼─→ verifySubscription() [front, throttle 60s]
Settings "Verificar agora" ─┘              │
                                           ▼
                         plans-verify (edge function, verify-jwt LIGADO)
                                           │ valida dono (requireOwner do checkout)
                                           │ lê última linha de subscription_payments
                                           │   com mp_preapproval_id (service_role)
                                           ▼
                         GET /preapproval/{id}  (API do MP, timeout 8s)
                                           │
                                           ▼
              private.register_plan_payment  (MESMA RPC idempotente do webhook)
                                           │
              restaurants.status = ativo | inadimplente | (nada, se pending)
```

Webhook e verificação convergem na mesma RPC: não existe caminho de efeito divergente.
Estado autoritativo vem sempre da API do MP (igual ao webhook: o corpo do cliente nunca
é fonte de verdade).

## 2. Backend - `supabase/functions/plans-verify/index.ts`

- **Deploy mantendo verify-jwt** (só painel logado chama; o contrário do webhook).
- `POST` com CORS mesmo molde do `plans-checkout`. Corpo: `{ restaurantId? }`.
  - **Com `restaurantId`** → `requireOwner` idêntico ao do `plans-checkout`
    (scoped client com o JWT do caller, papel `dono` em `restaurant_members`).
  - **Sem `restaurantId`** → o servidor lista via RLS as lojas onde o caller é dono e
    verifica todas (é o caso do `/planos`, que não conhece a membership). 1 GET por loja.
- Com **service_role**: lê a linha **mais recente** de `subscription_payments` daquela
  loja que tenha `mp_preapproval_id` não-nulo (a assinatura corrente).
  - Sem linha → `200 { ok: true, checked: false, reason: "no_subscription" }`.
    (Caso legítimo: cliente nunca iniciou checkout - ou insert do checkout falhou.)
- `GET https://api.mercadopago.com/preapproval/{id}` com `AbortSignal.timeout(8000)`.
  - Falha/timeout → `502` e **nenhum efeito no banco** (cliente tenta de novo).
- Mapeia `status` **exatamente como o `plans-webhook`** (authorized/cancelled/paused/
  rejected/expired/pending) e chama `register_plan_payment` com plano/valor da própria
  linha (fallback `metadata` do preapproval) e `period_end = next_payment_date`.
  `p_payment_id = null` (reconciliação é sobre a assinatura, não sobre um ciclo).
- Resposta: `200 { ok: true, results: [{ restaurantId, status }] }`.
- Sem `mp_access_token` em `private.platform_secrets` → `409 integration_not_configured`
  (mesmo contrato do checkout).

**Por que só a mais recente:** no gate o cliente está bloqueado - a linha mais recente É
a assinatura corrente. Loja com assinatura ativa não chega ao gate. 1 GET por verificação
mantém a cota da API do MP previsível.

**Idempotência:** reexecutar a verificação reaplica o mesmo status (upsert por
`mp_preapproval_id` na própria RPC) - repetir não tem efeito colateral.

## 3. Frontend

### Helper único - `verifySubscription()` em `src/lib/realdata.ts`

Mesmo molde de `startPlanCheckout`:

- **Antes de chamar**, aplica o throttle: chave `verify:<restaurantId ?? "all">` em
  `localStorage`, janela de 60s. Dentro da janela → outcome `throttled`, **sem chamada
  de rede**.
- Invoca `supabase.functions.invoke("plans-verify", { body: { restaurantId } })`
  (`restaurantId` omitido no modo "all").
- Traduz status HTTP em outcome tipado e mensagem pt-BR (seção 4).

### Lógica pura - `src/lib/subscription.ts`

- `canVerify(lastAt: number | null, now: number): boolean` - throttle puro.
- `verifyMessage(outcome, httpStatus?): string` - mapeia outcome → texto mostrado na UI;
  o 2º argumento só discrimina as 4 mensagens de erro da seção 4 (tabela).
  Ambos na suite existente de `subscription.test.ts` (sem rede, sem storage).

### Gatilho 1 - Gate (`SubscriptionGate` + `App`)

- `App` passa `onRefresh = async () => { const outcome = await verifySubscription(id);
  setVerifyNote(...); refreshMembership(); }` - verificação **antes** de reler o banco.
- `SubscriptionGate` ganha prop `note?: string | null` (linha abaixo dos botões quando
  ainda bloqueado, ex.: "Ainda não localizamos um pagamento aprovado. Se você pagou,
  tente novamente em instantes.").
- O botão passa a **aguardar a promise** de `onRefresh` antes de sair do estado
  "Verificando...", mantendo os 1500ms mínimos de spinner já testados.
- `onRefresh` continua sendo chamado uma única vez por clique (teste atual preservado).

### Gatilho 2 - Retorno do checkout (`PublicSite`)

- Quando `assinatura=retorno` **e** existe sessão (`useSession` já importado):
  `useEffect` dispara `verifySubscription()` (modo "all" - sem restaurantId).
- O banner deixa de ser texto morto e vira estado:
  - verificando → "Confirmando seu pagamento com o Mercado Pago…"
  - ativo → "Pagamento confirmado! Sua assinatura está ativa."
  - pendente → "Pagamento em processamento. A ativação pode levar alguns minutos."
  - rejeitado/sem-cobranca/erro/throttled → texto de erro específico (seção 4).
- Sem sessão → banner estático como hoje (não há como verificar sem JWT).

### Gatilho 3 - Settings (`Settings.tsx`)

- Botão **"Verificar pagamento"** no card Assinatura, visível quando `subState`
  difere de `ativo` (trial/desconhecido - vencido/suspenso caem no gate, que já tem
  o dele). Chama `verifySubscription` + `refreshMembership` + mostra `verifyMessage`.
- `throttled` no próprio card mostra o texto de "aguarde um minuto" sem rede.

## 4. Contrato de erros

| Situação | plans-verify | Outcome no front | Mensagem |
|---|---|---|---|
| Verificado e authorized/approved | `200 results[].status` | `ativo` | "Pagamento confirmado! Sua assinatura está ativa." |
| Verificado e pending | `200 results[].status` | `pendente` | "Pagamento em processamento. A ativação pode levar alguns minutos." |
| Verificado e cancelled/paused/rejected/expired | `200 results[].status` | `rejeitado` | "O Mercado Pago não aprovou esta assinatura. Regularize em Planos para religar o acesso." |
| Sem preapproval | `200 checked:false` | `sem-cobranca` | "Nenhuma cobrança encontrada para este restaurante. Se você pagou, fale com o suporte." |
| MP fora / timeout | `502` | `erro` | "Não foi possível consultar o gateway agora. Tente novamente em instantes." |
| Sem `mp_access_token` | `409` | `erro` | reusa "ainda em homologação" do checkout |
| Não dono / sessão inválida | `403/401` | `erro` | "Sem permissão para verificar esta assinatura." |
| Função não publicada | `404` | `erro` | "A verificação ainda não foi publicada. Fale com o suporte." |
| Dentro da janela de 60s | - (sem chamada) | `throttled` | "Verificação repetida - aguarde um minuto." |

Falha em nenhum caso mexe no estado da assinatura: ou a consulta deu certo e aplica o
estado autoritativo do MP, ou não faz nada (fail-safe igual ao webhook).

## 5. Testes

- `src/lib/subscription.test.ts`: `canVerify` (primeira chamada, dentro da janela, fora
  dela, `lastAt` nulo, relógio andando para trás) + `verifyMessage` (1 caso por outcome,
  ~7). Total novo: ~12 testes.
- `src/SubscriptionGate.test.tsx`: adaptar o teste do spinner para promise assíncrona
  (libera só após resolver + 1500ms) + teste do `note` visível/nota nula.
- Função Deno: typecheck sintático com `tsc --noResolve` (protocolo das demais funções -
  deno não instalado neste ambiente).
- Pipeline verde: `pnpm typecheck` → `pnpm test` → `oxfmt` → `pnpm build`.

## 6. Deploy e ordem de commit

1. **Commit 1 (pendente, anterior a este spec)**: fixes de segurança sem commit -
   `supabase/12_sessao_ociosa.sql`, `supabase/16_qr_segredo_mesa.sql`, QR-segredo no
   front (`routes.ts`, `realdata.ts`, `App.tsx`, `QrStudio`, `Cashier`, `data.ts`) e
   `src/lib/routes.test.ts`.
2. **Commit 2**: este spec.
3. **Commit 3**: implementação (função + front + testes).
4. **Deploy**: `supabase functions deploy plans-verify` (verify-jwt **mantido**) - linha
   nova no `PUBLICACAO.md` junto das demais; **re-deploy** de `plans-checkout` (mudou o
   `backUrl`, verify-jwt mantido). A migração `16_qr_segredo_mesa.sql` segue
   sendo aplicada manualmente pelo usuário no SQL Editor (fora do escopo deste spec).

Sem migração nova, sem segredo novo (`private.platform_secrets` já existe e já é lida
pelo checkout).

## 7. Exceção de localhost no `backUrl` (adição aprovada em 2026-10-17)

**Problema:** o `plans-checkout` valida o retorno com
`/^https:\/\/[^\s]+\/planos(\?|$)/`. Comprando a partir de `http://localhost:8443`
(dev server do Vite) o `backUrl` vem `http://…` → a função responde **400 antes de
criar a preapproval** - o checkout nunca abre em dev, mesmo com deploy e token certos.

**Mudança:** aceitar também `http://localhost:<porta>/planos` (qualquer porta) além do
`https://` atual. Tudo fora desses dois formatos continua recusado - não é abertura
genérica para `http://` de domínios arbitrários (o back_url continua sendo a única
origem do nosso próprio painel/landing).

- Arquivo: `supabase/functions/plans-checkout/index.ts` (regex do `handleStart`).
- Teste: validação da regex extraída para função pura testável, cobrindo `https` ok,
  `http://localhost:8443` ok, `http://example.com` rejeitado, URL de outra rota
  rejeitada.
- **Ressalva registrada:** em conta de produção o Mercado Pago pode se recusar a
  redirecionar para `http://`; nesse caso a compra em dev é testável até o pagamento e
  o retorno só em produção. Descobrir no teste empírico com o token de teste do MP.

Essa mudança é pré-requisito do teste ponta-a-ponta em dev, mas **independente** da
reconciliação - vai em commit separado (commit 4), depois da implementação principal.

## 8. Adiamento (2026-10-18): checkout por plano hospedado

O modelo original (preapproval direto com `init_point`) está **bloqueado para
integrações novas do Mercado Pago**: `POST /preapproval` sem plano responde
401 `This app can't create preapprovals without a plan`, e com
`preapproval_plan_id` exige `card_token_id` (cobrança com cartão na mão - docs
oficiais: "A subscription with an associated plan must always be created with
your card_token_id"). O caminho hospedado viável é o **`init_point` do próprio
plano**:

- **`plans-checkout`** (`ensureMpPlan`): cria - ou reusa, via
  `preapproval_plan/search` - um **plano por restaurante**
  (`external_reference = restaurantId`, motivo/valor/frequência decididos no
  servidor, `PLANS`) e devolve o `init_point` do plano. Sem linha pendente em
  `subscription_payments`: a assinatura nasce no MP quando o comprador paga e o
  histórico entra pela RPC idempotente da 15.
- `back_url` do plano **não aceita localhost** (o MP valida URL pública): em dev
  o retorno é manual (volta no painel e clica "Já fiz o pagamento"); em
  produção, `PUT /preapproval_plan/{id}` troca pelo domínio real (ou apagar os
  planos e deixar o checkout recriar).
- **`plans-verify`**: acha a assinatura por
  `GET /preapproval/search?external_reference=<restaurantId>` (no fluxo por
  plano o MP cria a preapproval no pagamento herdando o plano); fallback
  legado para o id gravado no `subscription_payments` (fluxo 2026-10-17). O
  plano vem de `restaurants.plan` (fonte server-side do plano escolhido).
- **`plans-webhook`**: sem mudança - já lê `external_reference` antes do id.
  A ativação automática exige registrar a URL global de webhooks no painel do
  MP (tema Assinaturas); enquanto isso, a religação é pelo botão "Já fiz o
  pagamento" (`plans-verify`).
