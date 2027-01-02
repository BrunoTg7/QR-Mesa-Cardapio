# Checkout transparente na landing /planos - design (2026-10-23)

## 1. Contexto e decisões

Hoje o clique em "Assinar" na landing **redireciona** para o checkout hospedado
do Mercado Pago (init_point do plano por restaurante, spec da reconciliação
§8). O usuário quer comprar **sem sair do site**.

Decisões registradas na conversa:

- **Cartão + Pix no mesmo modal.** O cartão é 100% transparente (form no
  modal); Pix/boleto são concluídos no checkout hospedado do MP - a API de
  assinatura exige `card_token_id` (só cartão) e **Pix pela API só existe como
  pagamento avulso, que não financia recorrência** hoje. O checkout hospedado
  oferece Pix/boleto (strings "Pix"/"Boleto" presentes na página do
  `init_point`, verificado empiricamente).
- **Modal só na landing** (cards de `Plans` - Home e `/planos`). Banner do
  painel e card Assinatura do Settings **ficam como estão** (redirect
  hospedado).
- **Modal próprio + SDK oficial** `MercadoPago.js` v2 (campos em iframe do MP;
  sem dependência npm). Payment Brick e iframe do checkout descartados.
- Chave pública do MP segue a regra das chaves: **nada no `.env`** - mora em
  `private.platform_secrets.mp_public_key` e é entregue por `plans-checkout`
  (verify-jwt).

## 2. Comportamento (UX)

- Clique em "Assinar" (dono logado, assinatura não ativa) → abre
  `PlanCheckoutModal`; visitante anônimo segue no "Começar teste gratuito";
  sem permissão → "Ir para o painel" (inalterado).
- Duas abas: **Cartão** (form transparente) e **Pix ou boleto** (redirect ao
  init_point já existente; retorno automático em
  `/planos?assinatura=retorno` já implementado).
- Sucesso no cartão → tela "Assinatura ativa!" → `onVerified()` recarrega a
  membership → cards viram "Ir para o painel" e o banner do painel some,
  **sem reload**.
- Recusa/erro → `role="alert"` no modal; botão reabilita. Enquanto envia,
  botão "Enviando..." travado (X/fechamento bloqueados).
- Falha ao montar o form (SDK/chave) → alerta + botão de fallback
  "Pagar no Mercado Pago" (hosted) - nunca beco sem saída.

## 3. Fluxo do cartão (dados)

1. Modal abre → `fetchPlanPublicKey()` (`plans-checkout` com
   `{action:"public-key"}`, verify-jwt) → `loadMpSdk()` (script
   `sdk.mercadopago.com/js/v2`, injetado uma vez) → `mp.cardForm({iframe:true})`.
2. Form: número, validade, CVV, nome impresso, e-mail, CPF/CNPJ (select de
   tipo + número), parcelas **forçadas em 1x** (mensalidade não parcela).
3. Submit → SDK gera token de cartão (uso único, 7 dias) →
   `subscribeWithCard({restaurantId, plan, cardTokenId, holderEmail})`.
4. **`plans-subscribe`** (nova função, verify-jwt):
   - `requireOwner` idêntico ao `plans-checkout` (só dono);
   - token em `platform_secrets` → 409 `integration_not_configured`;
   - `ensureMpPlan` de `supabase/functions/_shared/plans.ts` (extraído do
     `plans-checkout`; agora devolve `{planId, initPoint}`) - plano por
     restaurante com cache (`preapproval_plan/search`);
   - `POST /preapproval {preapproval_plan_id, card_token_id, external_reference:
     restaurantId, status: "authorized", payer_email?, back_url}` - é o modelo
     documentado do MP para assinatura **com plano** (exige cartão na mão);
   - **RPC `private.register_plan_payment`** (migração 15) com o status
     autoritativo do MP → `restaurants.status = 'ativo'` + plano/valor na
     HORA; a linha em `subscription_payments` nasce aqui (idempotente por
     `mp_preapproval_id`);
   - resposta `{ok, activated, status}`: `activated = status ∈ {authorized,
     approved}`.
5. Front: `activated=true` → sucesso. `activated=false` (RPC falhou ou status
   pendente) → **`verifySubscription(restaurantId)`** (reconciliação por busca
   já existente) → ativo ⇒ sucesso; senão mostra a mensagem do verify. A
   própria assinatura criada é encontrada pelo `external_reference`, então a
   falha de RPC se autocura.

## 4. Pix/boleto (aba)

Mesmo `runPlanCheckout`/`startPlanCheckout` de hoje (redirect ao init_point).
Erro do redirect aparece no modal. Retorno em
`/planos?assinatura=retorno` → auto-verify do PublicSite (já existe); após o
verify, o `onVerified()` também é chamado para recarregar a membership da
landing (hoje ficaria stale até reload).

## 5. Contratos

- `LandingPurchase` (PublicSite, tipagem; só o App consome) ganha:
  `restaurantId: string` e `onVerified: () => void`. `onSubscribe` passa a
  **abrir o modal** (devolve `null`; continua `Promise<string | null>` - se a
  membership ainda carregou, devolve erro e o alerta aparece no card, mecanismo
  já existente). **Zero mudança de lógica no PublicSite.**
- `realdata`: `fetchPlanPublicKey()`, `subscribeWithCard()` +
  `PLAN_SUBSCRIBE_STATUS_MESSAGES` (402 recusa do cartão com a causa do MP
  quando legível, 403/404/409/502 espelhando o checkout hospedado).
- `src/lib/mpSdk.ts`: `loadMpSdk()` (script único + memo de Promise + timeout
  de 15s), `createCardForm(publicKey, config)` (usa `window.MercadoPago`) -
  interface `MpCardForm` pequena, injetável nos testes via `vi.mock`.

## 6. Testes (TDD)

- `PlanCheckoutModal.test.tsx` (mock de `mpSdk` + `realdata`): montagem e
  botão habilitado; sucesso religa e fecha; recusa → alerta + retry;
  ativação diferida cai no verify; aba Pix chama `onHosted`; falha do SDK
  oferece fallback hospedado; X fecha.
- `mpSdk.test.ts`: script injetado uma vez (2ª chamada reusa), resolve no
  evento `load`, rejeita no `error` (e libera nova tentativa), atalho quando
  `window.MercadoPago` já existe.
- `PublicSite.test.tsx`: fixture `purchase` ganha os novos campos (contrato
  inalterado, 5 casos seguem válidos).
- Funções Deno: sem suite (padrão do projeto) - sintaxe com
  `tsc --noResolve` + deploy manual.
- Pipeline: `format`, `typecheck`, `vitest run`, `build` verdes.

## 7. Riscos e fora de escopo

- **Pix/boleto nunca foi nem é transparente aqui** - depende do suporte do MP
  a recorrência via Pix na API de assinaturas (Pix Automático não exposto
  hoje). Reavaliar quando o MP documentar.
- **Primeira cobrança é agendada (~1h)** após a criação com `card_token`:
  ativamos no status `authorized`; falha posterior do 1º pagamento cai no
  webhook/verify (reconciliação existente → `inadimplente`).
- **3DS/autenticação extra**: se o MP exigir challenge no form simples, o
  fallback hospedado do próprio modal cobre.
- **Token de cartão é de uso único**: uma tentativa não pode ser repetida com
  o mesmo token; cada submit gera token novo. Dupla assinatura manual (duas
  tentativas aprovadas) é risco pré-existente do fluxo hospedado também -
  fora do escopo (cancelamento/gestão é pós-checkout).
- **`mp_public_key` precisa ser preenchida** (`update private.platform_secrets
  set mp_public_key = '...' where id = true;`) - até lá `plans-checkout`
  responde 409 e o modal cai no fallback hospedado.
- Migração 17: `alter table private.platform_secrets add column
  mp_public_key text` (linha única `id = true`, mesmo espelho do token).

## 8. Arquivos

- Novos: `src/PlanCheckoutModal.tsx` (+ teste), `src/lib/mpSdk.ts` (+ teste),
  `supabase/functions/plans-subscribe/index.ts`,
  `supabase/functions/_shared/plans.ts`, `supabase/17_chave_publica_mp.sql`.
- Mudam: `supabase/functions/plans-checkout/index.ts` (action public-key +
  import compartilhado), `src/lib/realdata.ts`, `src/App.tsx` (estado do
  modal, `purchase`, render), `src/PublicSite.tsx` (só o tipo
  `LandingPurchase`), `src/PublicSite.test.tsx` (fixture).
- Inalterados: `PlanBlockedBanner`, `Settings`, `plans-verify`,
  `plans-webhook`, RPC da 15.
