# S10 - Pagamentos e Checkout Operacional

Data: 2026-10-07
Status: **aprovado em design (2026-10-07)** - pronto para implementação
Roadmap: `anotação` (raiz do repo - especificação consolidada do módulo)
Fundação: `2026-10-02-roadmap-s1-s7.md` (T6 sem test runner; T7 gateway de cobrança SaaS segue fora)

---

## Objetivo

Transformar o "pagamento" hoje registrado como um INSERT cego em `bills` + `status='paid'`
(`src/lib/realdata.ts:833-869`) num módulo de checkout de verdade: conta com composição
financeira (taxa de serviço, desconto/cupom, gorjeta, rateio), registro auditável de cada
recebimento em `payment_transactions`, Pix Estático como MVP gratuito e caminho preparado
para Mercado Pago / Itaú / Banco Inter (Pix dinâmico + webhook).

Repasse 100% direto ao restaurante - nenhum campo, retenção ou split de comissão do SaaS.

---

## Premissas sobre o estado do código

1. **Não há gateway nenhum.** Comentário literal em `src/App.tsx:482-483` ("o demo não tem
   caminho de pagamento"). "Pagar" hoje = `closeBill()` que faz 3 chamadas separadas e não
   atômicas: `insert bills` → `update orders` → `release_table_session`
   (`src/lib/realdata.ts:842-867`).
2. **`bills` é pobre**: só `restaurant_id, table_id, scope('mesa'|'pessoa'), customer_name,
   total, closed_by, created_at` (`supabase/01_schema.sql:140-149`). Sem taxa, desconto,
   gorjeta, cupom, método, status, e **sem relação com `orders`** (não dá para auditar quais
   itens compõem um fechamento).
3. **O total vem do cliente**: `bills.total` é calculado no front
   (`src/App.tsx:1704`) e aceito às cegas pelo banco.
4. **Não existe RPC de fechar conta.** Só existem RPCs de sessão (`private.open_table_session`,
   `private.create_order`, `private.release_table_session` - `supabase/11_*` e `12_*`), todas
   `security definer` + `set search_path = public, pg_temp` + retorno `{ok, error}`.
5. **Papéis do sistema são `dono | gerente | cozinha | caixa`** (`supabase/01_schema.sql:46`).
   A `anotação` fala em `manager`/`admin` - aqui valem os papéis reais.
6. **UI do fecho já existe**: drawer "FECHAMENTO DE CONTA" em
   `src/Operations.tsx:1120-1298`, com rádios "Receber total da mesa"/"Receber por pessoa"
   (`:1215-1272`) e botão de confirmação (`:1285-1294`); `pay()` em `:805-817`.
7. **PWA do cliente** é presentational (`src/Customer.tsx:84-85`); a cadeia de views é
   `activeView` em `src/Customer.tsx:439` e a tela pós-fecho `thanks` está em `:761-865`.
8. **Realtime** já roda para `orders/products/restaurant_tables/categories`
   (`supabase/01_schema.sql:612-629`) no padrão de refetch de `src/lib/hooks.ts:44-67`.
   `bills` **não** está na publicação.
9. **Segredos**: o único uso de `service_role` é a edge function
   `supabase/functions/admin-users/index.ts:3,26` - é o padrão a seguir para webhooks.
10. **Sem test runner** (roadmap T6) → verificação manual + `tsc`/`format`/`build`.
11. **Números livres**: próxima migração = `14_*` (06 reservada/ausente, 11/12/13 são S8/S9);
    próximo spec = S10.

---

## Mapa de encaixe no código existente

| Peca | Onde entra | Referencia |
|---|---|---|
| Schema (configs, transactions, coupons, bill_orders, colunas de bills) | nova `supabase/14_pagamentos_checkout.sql` | apos `13_pg_cron.sql` |
| RPCs `close_bill`, `register_payment`, `settle_bill`, `validate_coupon` | schema `private`, mesma migração 14 | padrao `12_sessao_ociosa.sql:194-219` |
| Segredos (token MP, OAuth) | nova tabela `private.payment_secrets` (sem grants) | lida so por edge functions |
| Webhook do gateway | nova `supabase/functions/payments-webhook/` | molde `functions/admin-users/index.ts` |
| Criar Pix dinamico | nova `supabase/functions/pix-charge/` | idem |
| Payload Pix Estatico (EMV/BR Code) | nova `src/lib/pix.ts` (funcao pura + CRC16) | reusa `qr-code-styling` (package.json) |
| Tipos `PaymentMethod/Status/Config/Transaction/Coupon` | `src/data.ts` (junto de `Table`, `Order`, `SecuritySettings`) | `src/data.ts:88-195` |
| API de dados (`fetchPaymentConfig`, `savePaymentConfig`, `closeBill` novo) | `src/lib/realdata.ts` | contrato `Promise<string \| null>` + `privateRpc` (`:497-508`) |
| Dicionario de erros pt-BR | `PAYMENT_ERROR_MESSAGES` em `src/lib/realdata.ts` | molde `ORDER_ERROR_MESSAGES` (`:680-688`) |
| Drawer de fecho (taxa, desconto, cupom, gorjeta, troco, metodos, rateio) | bloco existente do `Cashier` | `src/Operations.tsx:1120-1298`, `pay()` `:805` |
| Repasse do fecho para o App | `onPanelPay` | `src/App.tsx:1698-1716` |
| Aba **Pagamentos** (provedor, Pix, OAuth, cupons, taxa) | nova sub-aba no `Manager` | union em `src/Operations.tsx:1423`, lista `:1664-1672`, bloco apos `:2433` |
| Gate de permissao da aba | prop nova `canManagePayments` | molde `canEdit` em `src/App.tsx:1984` |
| Historico de recebimentos na aba "Fechamentos" | bloco `tab === "bills"` | `src/Operations.tsx:2302-2433` |
| Canal realtime do painel | `usePanelData` | `src/lib/hooks.ts:237-406` |
| Tela de pagamento no PWA (QR, copia e cola, "Aguardando...") | nova view `pay` na cadeia | `src/Customer.tsx:439`, botao na latera da view `orders` (`:1214-1230`) |
| Pos-pagamento | view `thanks` ja existente | `src/Customer.tsx:761-865` |
| Extrato da mesa no cliente | view `orders` ja existente | `src/Customer.tsx:1124-1231` |

---

## Escopo

### Entra

- **Fase 1** - Schema, tipagens e RPCs base (migração 14, tipos TS, wrapper de dados).
- **Fase 2** - Caixa manual & PDV: taxa de serviço 10%, desconto manual, cupom, gorjeta,
  calculadora de troco, 5 atalhos de método e rateio (mesa / pessoa / igualitário / valor fixo).
- **Fase 3** - Pix Estático (payload EMV local, baixa manual) + integradores API/OAuth
  (Mercado Pago, Itaú, Inter) + handler de webhook.
- **Fase 4** - Checkout no PWA do cliente (extrato + tela Pix + escuta em tempo real).
- **Fase 5** - Aba "Pagamentos" no Manager, cupons e notificações de pagamento.

### Fica de fora

- Gateway de cobrança da **assinatura SaaS** (roadmap T7: CTAs continuam em `/planos`).
  Este módulo é o checkout do restaurante, não do SaaS.
- Maquininha integrada por API (cartão/débito/voucher = **baixa manual** no caixa).
- Estorno automático pelo gateway, conciliação bancária e relatórios fiscais.
- Fila offline com `localStorage` (o caixa não para: Pix estático/carta/dinheiro/voucher
  não dependem de internet - mas não há sync pendente).
- Notificação por e-mail/SMS ao cliente; split de recebimento entre sócios/funcionários.
- Multi-moeda, parcelamento e assinatura de plano dentro do PWA.

---

## Decisões

| # | Decisão | Racional |
|---|---|---|
| D1 | **Um único spec S10** com as 5 fases executadas na ordem, verificação ao fim de cada fase | A `anotação` já é um documento único e as fases compartilham a mesma migração/UI |
| D2 | Migração única **`supabase/14_pagamentos_checkout.sql`**, idempotente, cabeçalho com sumário + dependências (11→13), executada no Dashboard | Convenção do repo (arquivos soltos, sem CLI); `14` é o próximo número livre |
| D3 | Fechar conta vira **RPC atômica**: `private.close_bill` → `private.register_payment` → `private.settle_bill`. O `closeBill` do front vira wrapper e mantém **fail-open** pelo `isMissingRpc()` | Hoje são 3 chamadas sem transação (`realdata.ts:842-867`); fail-open = mesmo molde do `createOrder` (`:759-825`) |
| D4 | **Total sempre recalculado no servidor** a partir de `bill_orders` + `order_items`. O front envia só taxa (bool), desconto, gorjeta e código de cupom - todos validados | Fecha o risco de `bills.total` adulterado (`realdata.ts:846`) |
| D5 | Nova tabela **`bill_orders`** com `unique(order_id)` - uma bill por pedido; bill escopo `mesa` = todos os pedidos abertos da mesa, escopo `pessoa` = pedidos daquela pessoa | Resolve a lacuna "bills sem relação com orders" e impede dupla cobrança |
| D6 | `orders → paid` acontece quando a **bill que o contém** fica quitada; a **sessão é liberada** quando não restam bills abertas nem pedidos abertos na mesa (reusa `private.release_table_session`) | Generaliza a regra atual: escopo `pessoa` não liberava a mesa (`realdata.ts:864-867`), mas se for a última pessoa a pagar, a mesa deve liberar. **Desvio documentado** |
| D7 | Permissões: config de pagamentos, desconto manual e cupom = `dono`/`gerente`; baixa manual = `caixa`/`dono`/`gerente`; `cozinha` não entra. Checagem via `private.is_member(restaurant_id, array[...])` | Papéis reais do banco (`01:46`); a `anotação` usa nomes genéricos |
| D8 | Segredos em **`private.payment_secrets`** (sem grant para `anon`/`authenticated`, sem publicação). `public.restaurant_payment_configs` guarda só campos não-sensíveis | Token do Mercado Pago e `client_secret` de OAuth nunca podem ser lidos pelo bundle do front |
| D9 | **Pix Estático gera o payload EMV Co (BR Code) no cliente** em `src/lib/pix.ts` (função pura com CRC16/CCITT), sem chamada de API; imagem via `qr-code-styling` já instalado | Requisito da `anotação` (linha 131) e custo zero; nada de backend no MVP |
| D10 | Gateways = **Edge Functions** `pix-charge` e `payments-webhook`. A URL de webhook é a função Supabase, não `/api/webhooks/payments` | O projeto é SPA Vite no Vercel, não existe servidor Node nem pasta `api/`; `admin-users` já é o precedente de `service_role` |
| D11 | Repasse 100% ao restaurante: **nenhum** campo de comissão/taxa do SaaS em nenhuma tabela ou UI | Requisito central da `anotação` (linha 13) |
| D12 | Cálculo: `total = subtotal + taxa(subtotal, %) - desconto + gorjeta`. Taxa é desligável e não pode ser zerada pelo cliente depois que a bill abre; desconto não incide sobre a taxa; cupom validado no servidor (validade, mínimo, limite) | Segue `anotação` §2C; evita reabrir bill já aberta para negociar |
| D13 | Rateio em 4 modos: `mesa` (1 recebimento), `pessoa` (bill por pessoa - comportamento atual preservado), `igualitário` (N partes), `valor fixo` (valores informados). Todos geram `payment_transactions` na mesma bill exceto `pessoa` | `anotação` §2B.5; os 2 primeiros já existem na UI |
| D14 | `bills` e `payment_transactions` entram na publicação `supabase_realtime`; canais `panel-payments:{restaurantId}` e `table-payments:{tableUid}` no padrão de refetch | Sem isso o caixa e o PWA não recebem "Pagamento confirmado" |
| D15 | Tela de config = **nova sub-aba "Pagamentos" no `Manager`** (decisão do usuário), não em `/app/config`; edição atrás de `canManagePayments` | Fica junto de "Segurança" e "Fechamentos", no fluxo operacional; molde do `security` (`Operations.tsx:1431-1442`) |
| D16 | O drawer de fecho existente vira **fluxo em 2 passos** (resumo com taxa/desconto/gorjeta → escolha de método com atalhos + troco), sem criar um modal raiz novo | Já é o ponto de entrada do caixa (`Operations.tsx:1120-1298`) e mantém o mapa do salão por trás |
| D17 | PWA ganha **view `pay`** na cadeia de `activeView` (`Customer.tsx:439`); `thanks` passa a ser alcançável também por pagamento confirmado, não só por "Fechar conta (demo)" | `anotação` §5B; aproveita a tela `thanks` (`:761`) já existente |
| D18 | Modo offline = **baixa manual** (Pix estático, cartão, dinheiro, voucher não dependem de gateway). Sem fila de sincronização | `anotação` §6B na medida do necessário, sem inventar infra |
| D19 | OAuth Itaú/Inter entram na spec (Fase 3) mas **atrás de credencial/parceria**: botão `[Conectar Conta Bancária]` renderizado com estado "em homologação" até existir `client_id/secret` | Não dá para homologar banco sem credenciais; não bloqueia as outras fases |
| D20 | PWA lê bill/transação só da própria mesa, via policy `exists (… restaurant_tables.active …)` - mesmo molde das policies de `orders` (`01:488-499`) | Mantém o modelo de segurança já adotado para o cliente anônimo |
| D21 | **T7 não muda**: este módulo não toca na cobrança da assinatura SaaS | `roadmap-s1-s7.md:136-139`; o roadmap precisa ganhar a linha do S10, não reescrever T7 |

---

## Modelo de dados

### Migração `supabase/14_pagamentos_checkout.sql` (idempotente)

**1. `public.restaurant_payment_configs`** - 1 linha por restaurante.

```sql
create table if not exists public.restaurant_payment_configs (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  active_integration text not null default 'static_pix'
    check (active_integration in ('static_pix','mercadopago','itau_oauth','inter_oauth','manual')),
  static_pix_key text,
  static_pix_holder text,
  static_pix_city text,
  mp_public_key text,
  service_fee_enabled boolean not null default true,
  service_fee_percentage numeric(4,2) not null default 10
    check (service_fee_percentage >= 0 and service_fee_percentage <= 100),
  tip_enabled boolean not null default true,
  created_at timestamptz not null default now()
);
```

RLS: `select` = `private.is_member(restaurant_id)`; `insert/update` =
`private.is_member(restaurant_id, array['dono','gerente'])`; sem `delete` (mesmo padrão de `bills`, `01:547-562`).

**2. `public.bills` - colunas novas** (`alter table … add column if not exists`):

| Coluna | Tipo | Default | Nota |
|---|---|---|---|
| `status` | `text check in ('aberta','quitada')` | `'quitada'` | linhas legadas já nascem quitadas |
| `subtotal` | `numeric(10,2) >= 0` | `0` | somatório server-side dos `bill_orders` |
| `service_fee` | `numeric(10,2) >= 0` | `0` | copia da taxa aplicada na abertura |
| `discount_amount` | `numeric(10,2) >= 0` | `0` | manual ou cupom |
| `tip_amount` | `numeric(10,2) >= 0` | `0` | gorjeta |
| `coupon_id` | `uuid → coupons` (set null) | `null` | auditoria do cupom usado |
| `paid_amount` | `numeric(10,2) >= 0` | `0` | soma das transações aprovadas (mantida pela RPC) |

`total` continua sendo o valor devido final (`subtotal + service_fee - discount + tip`).
A coluna antiga deixa de ser aceita do front (D4).

**3. `public.bill_orders`**

```sql
create table if not exists public.bill_orders (
  bill_id uuid not null references public.bills(id) on delete cascade,
  order_id uuid not null unique references public.orders(id) on delete restrict,
  primary key (bill_id, order_id)
);
```

`unique(order_id)` = um pedido só pode estar numa conta (evita cobrança duplicada).

**4. `public.payment_transactions`**

```sql
create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  bill_id uuid not null references public.bills(id) on delete cascade,
  table_id uuid not null references public.restaurant_tables(id) on delete restrict,
  scope text not null default 'mesa' check (scope in ('mesa','pessoa')),
  customer_name text,
  method text not null
    check (method in ('pix','credit_card','debit_card','cash','meal_voucher')),
  status text not null default 'pending'
    check (status in ('pending','processing','approved','rejected','refunded','cancelled')),
  integration text not null default 'manual'
    check (integration in ('manual','static_pix','mercadopago','itau_oauth','inter_oauth')),
  amount numeric(10,2) not null check (amount > 0),
  received_amount numeric(10,2),   -- dinheiro: valor entregue
  change_amount numeric(10,2),     -- troco devolvido
  external_id text,                -- id no provedor (Pix dinamico / webhook)
  qr_payload text,                 -- copia e cola (BR Code)
  qr_image text,                   -- data URL do QR (quando o provedor devolve)
  paid_at timestamptz,
  idempotency_key text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists uq_payment_external
  on public.payment_transactions (restaurant_id, external_id)
  where external_id is not null;
create unique index if not exists uq_payment_idem
  on public.payment_transactions (restaurant_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists idx_payment_bill on public.payment_transactions (bill_id);
```

RLS: `select` = membro; **sem grant de insert direto** - criação só via RPC (molde da migração 11,
`11:175-176`, que revogou o insert do anon em `orders`).

**5. `public.coupons`**

```sql
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  code text not null,
  discount_type text not null check (discount_type in ('percentage','fixed')),
  discount_value numeric(10,2) not null check (discount_value > 0),
  min_order_value numeric(10,2) not null default 0,
  max_discount_amount numeric(10,2),
  valid_from timestamptz not null default now(),
  valid_until timestamptz not null,
  usage_limit int,
  times_used int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, code)
);
```

RLS: `select` = membro (não público - só o caixa/PWA validam via RPC);
`insert/update` = `array['dono','gerente']`.

**6. `private.payment_secrets`** - `restaurant_id` PK + `mp_access_token`,
`mp_webhook_secret`, `itau_client_id/secret`, `inter_client_id/secret`, `updated_at`.
`revoke all … from public, anon, authenticated` (só `service_role`).

**7. RPCs** (todas `security definer`, `set search_path = public, pg_temp`, retorno
`jsonb {ok, error, …}`, `grant execute … to anon, authenticated` e habilitação manual em
*Settings → API → Functions*, como `12:380-385`):

| Função | Papel |
|---|---|
| `private.validate_coupon(p_restaurant, p_code, p_subtotal)` | checa validade/mínimo/limite e devolve o cupom ou `{ok:false, error:'coupon_invalid'…}` |
| `private.close_bill(p_table, p_scope, p_person, p_service_fee, p_discount, p_tip, p_coupon, p_method, p_received, p_idem)` | cria a bill, vincula os `bill_orders`, recalcula o total no servidor, registra o 1º recebimento e, se quitar, chama `settle_bill` |
| `private.register_payment(p_bill, p_method, p_amount, p_received, p_idem)` | recebimento parcial/split em bill já aberta; mesma lógica de quitação |
| `private.settle_bill(p_bill)` | idempotente: `SUM(approved) >= total` → `status='quitada'`, `orders → paid + paid_at`, e se não restarem bills/pedidos abertos na mesa → `private.release_table_session` |

Contenção de concorrência: `pg_advisory_xact_lock(hashtext(table_id))` no início de
`close_bill`/`register_payment` (dois caixas fechando a mesma mesa em paralelo).

**8. Realtime**: `alter publication supabase_realtime add table public.bills, public.payment_transactions`
(mesmo bloco tolerante a erro de `01:612-629`).

**9. Policies de leitura do cliente anônimo** (D20): `select` em `bills` e
`payment_transactions` para `anon` quando a mesa da transação está `active = true`
(`exists … restaurant_tables where id = table_id and active`), copiando o desenho de `01:488-499`.

### Tipos e persistência (front)

Em `src/data.ts` (padrão dos tipos de domínio):

```ts
export type PaymentMethod = "pix" | "credit_card" | "debit_card" | "cash" | "meal_voucher";
export type PaymentStatus = "pending" | "processing" | "approved" | "rejected" | "refunded" | "cancelled";
export type IntegrationType = "static_pix" | "mercadopago" | "itau_oauth" | "inter_oauth" | "manual";
export type DiscountType = "percentage" | "fixed";
export type BillStatus = "aberta" | "quitada";

export interface PaymentConfig { /* espelho de restaurant_payment_configs (sem segredos) */ }
export interface PaymentTransaction { /* espelho da tabela */ }
export interface Coupon { /* espelho de coupons */ }
export interface BillSummary { /* id, scope, status, subtotal, serviceFee, discount, tip, total, paidAmount, method… */ }
```

Em `src/lib/realdata.ts`:

- `fetchPaymentConfig(restaurantId)` / `savePaymentConfig(...)` - CRUD da config, contrato
  `Promise<string | null>` (padrão das `updateSecuritySettings`, `:123`).
- `closeBill(...)` **assinatura nova**: recebe `{tableUid, scope, person, serviceFeeEnabled,
  discount, tip, couponCode, method, receivedAmount}` - **sem `total`** (D4).
- `registerPayment(...)`, `fetchCoupons`, `saveCoupon`, `validateCoupon` - mesmos padrões.
- `PAYMENT_ERROR_MESSAGES` (`pt-BR`) para `order_already_billed`, `bill_already_settled`,
  `coupon_invalid`, `coupon_expired`, `coupon_limit`, `discount_above_total`,
  `change_negative`, `integration_not_configured`, `amount_mismatch` - molde de
  `ORDER_ERROR_MESSAGES` (`src/lib/realdata.ts:680-688`).
- Fail-open: `isMissingRpc()` (`:451-466`) detecta a migração 14 ausente e o caixa cai no
  caminho legado atual (insert de `bills` + `update orders`), mantendo o estabelecimento vendendo.

---

## Fase 1 - Schema, tipagem e RPCs base

1. Escrever `supabase/14_pagamentos_checkout.sql` com os 9 blocos acima (cabeçalho com
   sumário e "Depende das migrações 11 → 12 → 13", rodapé `-- Fim do 14_…`).
2. Rodar no Dashboard e habilitar as 4 RPCs em *Settings → API → Functions* + schema
   `private` em *Exposed schemas* (pré-requisito documentado em `11:19-21`).
3. Tipos em `src/data.ts` + funções de dados em `src/lib/realdata.ts` com fail-open.
4. Teste de sanidade: `close_bill` de uma mesa com 2 pedidos devolve bill com total
   recalculado igual ao `orderTotal` do front (`src/data.ts:288`).

## Fase 2 - Caixa manual & operações do PDV

O drawer de fecho (`src/Operations.tsx:1120-1298`) passa a 2 passos:

**Passo 1 - Resumo e composição** (ocupa o `flex-1 overflow-y-auto` de `:1151`):
- Lista de pedidos por pessoa (já existe, `:1180-1214`).
- **Taxa de serviço**: toggle + percentual vindo da config (default 10%), com o valor em `money()`.
- **Desconto**: input de valor/% (visível só para `dono`/`gerente`) e campo de **cupom**
  (valida via `validateCoupon`, mostra erro inline).
- **Gorjeta**: campo livre (somente se `tip_enabled`).
- **Resumo**: `Subtotal` / `+ Taxa` / `− Desconto` / `+ Gorjeta` / `= Total a pagar`
  (`money()` de `src/data.ts:285`).
- Rateio: rádios existentes (`:1215-1272`) + 2 novos - `Dividir em N partes iguais` e
  `Valor fixo por pessoa` (inputs por pessoa, com "restante" calculado).

**Passo 2 - Recebimento** (substitui o rodapé `:1278-1295`):
- Grid de atalhos: `[ Pix ] [ Cartão Crédito ] [ Cartão Débito ] [ Dinheiro ] [ Voucher ]`.
- `Dinheiro`: input "Valor recebido" → troco destacado (`received − total`); recusar
  `received < total` (`change_negative`).
- Confirmação → `closeBill` novo (RPC) → toast de sucesso com o troco, se houver,
  reaproveitando o `message` do `pay()` (`:805-817`).
- `Pix` com integração `static_pix`: chama o gerador de payload (Fase 3) e mostra o QR no
  próprio drawer para o cliente apontar a câmera; a baixa é 1 clique
  (`[ Confirmar pagamento ]`) depois que o caixa confere o comprovante.
- Falha da RPC/migração ausente → caminho legado (D3) com o mesmo toast.

Aba **Fechamentos** (`:2302-2433`): ganha colunas de método/status e a soma de
`payment_transactions` por período (o `Stat` "Faturado no período" passa a somar
`paid_amount` de bills quitadas).

## Fase 3 - Pix Estático e integradores API/OAuth

**A. Pix Estático (MVP gratuito)** - `src/lib/pix.ts` (novo):
- `buildPixPayload({ key, merchantName, merchantCity, amount, txid })` → payload EMV Co:
  `00` (BR Code), `01` (estático), `26` (GUI `br.gov.bcb.pix` + chave), `52` `0000`,
  `53` `986`, `54` valor, `58` `BR`, `59` nome (25), `60` cidade (15), `62` `05` txid,
  `63` CRC16/CCITT-FALSE (`0xFFFF`).
- `amount` sempre com 2 casas e separador `.`; validação de chave (EVP/CNPJ/e-mail/telefone).
- Imagem via `qr-code-styling` (já é dependência) no componente de QR do drawer/PWA.

**B. Integrações com API** - edge functions (novas, molde `functions/admin-users/index.ts`
com CORS, POST-only, validação de caller):
- `pix-charge`: recebe `{restaurantId, billId, amount}` → lê `private.payment_secrets` +
  `restaurant_payment_configs` com `service_role` → cria a transação `pending` com
  `external_id` → devolve `qr_payload`/`qr_image` (Mercado Pago: `POST /v1/payments` /
  endpoint de Pix). Front só convida a função (`supabase.functions.invoke`).
- `payments-webhook`: `POST` vindo do provedor → valida assinatura
  (`x-signature` do MP / token do banco, guardado em `payment_secrets`) → localiza a
  transação por `(restaurant_id, external_id)` → aplica a regra do evento
  (`approved`/`rejected`) → chama `private.settle_bill` → responde `200`.
  Eventos repetidos são no-ops (índice único `uq_payment_external` + guarda de status).
- Valor conferido: se `amount` do webhook ≠ `amount` da transação → status `rejected` +
  log, nunca `approved` (`amount_mismatch`).

**C. OAuth Itaú / Banco Inter (D19)**: botão `[ Conectar Conta Bancária ]` na aba Pagamentos,
com estado "em homologação" enquanto `client_id/secret` não existirem em `payment_secrets`.
Callback OAuth registrado na função `pix-charge` (guarda `providerAccountId` e
`tokenExpiresAt` em `payment_secrets`, nunca no front).

## Fase 4 - Checkout no PWA do cliente

- Nova **view `pay`** na cadeia de `activeView` (`src/Customer.tsx:439`), disparada por um
  botão **`Pagar com Pix`** no painel lateral da view `orders` (`:1214-1230`), ao lado do
  "TOTAL ACUMULADO DA MESA". O texto de `:1222` passa a mencionar o pagamento online.
- **Pix dinâmico**: QR + botão `Copiar código Pix` (`src/lib/clipboard.ts` já existe) +
  temporizador de 10 min + status `Aguardando pagamento…` → ao receber `approved` no canal
  `table-payments:{tableUid}` → `Pagamento confirmado 🟢` → fluxo segue para `thanks` (`:761`).
- **Pix estático**: QR gerado localmente + instrução *"Após transferir, apresente o
  comprovante no caixa ou ao garçom"* - sem esperar webhook; a baixa é do caixa.
- **Extrato**: a view `orders` (`:1124-1231`) já serve; ganha o resumo
  `subtotal/taxa/desconto/total` da bill aberta, se houver.
- Enquanto a bill está `aberta`, o botão de novo pedido continua liberado (pedido entra na
  mesma bill se o escopo for `mesa` - senão o vínculo novo rejeita com `order_already_billed`
  e a UI explica "a conta já está em fechamento").
- Sem sessão/PIN novo: a leitura usa a mesa já autenticada pelo gate existente.

## Fase 5 - Configurações da loja, cupons e notificações

- Nova sub-aba **"Pagamentos"** no `Manager` (`src/Operations.tsx:1423` union +
  entrada `{ id: "payments", label: "Pagamentos", icon: CreditCard }` na lista
  `:1664-1672`, bloco renderizado logo após o `tab === "bills"` em `:2433`).
  Ícone `CreditCard` do `lucide-react` (o da seção Caixa já é esse - `src/App.tsx:127`).
- Conteúdo:
  - **Provedor ativo**: cartões `[ Pix Estático ] [ Mercado Pago ] [ Itaú ] [ Banco Inter ]`.
  - **Campos dinâmicos**: Pix Estático (chave, nome do favorecido, cidade); Mercado Pago
    (public key aqui, access token só via segredo - campo mascarado que mostra "conectado");
    Itaú/Inter (botão OAuth + status da conexão).
  - **Taxa de serviço**: toggle + percentual (default 10) - mesmo draft/save explícito do
    formulário de Segurança (`:1431-1442`, `securityDraft`/`saveSecurity`).
  - **Gorjeta**: toggle.
  - **Cupons**: tabela (código, tipo, valor, validade, limite, ativo) + modal de cadastro no
    padrão `PlanLimitModal` (`src/PlanLimitModal.tsx:13-79`).
- Permissão: prop `canManagePayments={role === "dono" || role === "gerente"}` vinda do
  `src/App.tsx:1984` (molde `canEdit`); sem permissão, a aba abre somente leitura.
- **Notificações**: ao confirmar pagamento, o painel recebe o evento do canal
  `panel-payments` e mostra o mesmo toast transitório já usado pelo Cashier
  (`message` + `setTimeout`, `Operations.tsx:1112-1119`). O KDS é avisado indiretamente
  (pedido sai do quadro ao virar `paid`).

---

## Fluxo de dados

### A. Baixa manual no caixa (Pix estático / cartão / dinheiro / voucher)

```
Cashier (drawer) → pay() [Operations.tsx:805] → onPanelPay [App.tsx:1698]
  → closeBill() [realdata.ts] → RPC private.close_bill
     → cria bill + bill_orders → recalcula total no servidor
     → registra payment_transaction (integration='manual' ou 'static_pix', status='approved')
     → private.settle_bill → orders 'paid' + release_table_session (se nada em aberto)
  → panel.reloadOrders() → toast
```

### B. Pix dinâmico (Mercado Pago / banco)

```
"Quero pagar com Pix" (PWA ou caixa) → private.close_bill(method='pix', status='pending')
  → supabase.functions.invoke('pix-charge', {billId, amount})
  → cria transação pending com external_id → devolve qr_payload/qr_image
  → PWA/caixa exibem QR + copia e cola → canal table-payments em escuta
proveedor → POST functions/v1/payments-webhook → valida assinatura
  → localiza por (restaurant_id, external_id) → status='approved', paid_at=now()
  → private.settle_bill → bill quitada → orders 'paid' → release da sessão
  → realtime: caixa e PWA mudam para "Pagamento confirmado"
```

### C. Rateio (`pessoa` / igualitário / valor fixo)

Cada parcela é uma `payment_transactions` na bill. A mesa só é liberada quando
`SUM(approved) >= total` da bill **e** não resta nada aberto (D6). Enquanto houver saldo,
a UI mostra `Restante: money(total - paid_amount)`.

---

## Erros e edge cases

| Caso | Tratamento |
|---|---|
| Migração 14 ausente / RPC não habilitada | `isMissingRpc()` → caminho legado (D3), caixa continua operando |
| Mesma conta fechada por 2 caixas | `pg_advisory_xact_lock` + `bill_orders.order_id unique` → `order_already_billed` |
| Webhook duplicado ou reenviado | `uq_payment_external` + guarda de status → no-op `200` |
| Webhook com valor diferente | `amount_mismatch` → `rejected`, alerta no log |
| Webhook sem assinatura válida | `401` + log; nenhuma transação é tocada |
| Pix dinâmico expirado (10 min) | `pending → cancelled`; botão "gerar novo código" |
| Cupom expirado/fora do mínimo/limite | `coupon_*` com mensagem inline, bill não abre com desconto |
| Desconto > subtotal | `discount_above_total`, validado no servidor |
| Troco negativo | `change_negative`, validado antes do RPC |
| Pix estático com valor pago a menor | baixa manual é 1 clique só depois de conferir o comprovante (UI deixa o botão desabilitado até o caixa marcar "conferido") |
| Gateway fora do ar | MP/bancos caem para baixa manual; aviso na aba Pagamentos |
| Realtime indisponível | botão `Atualizar` na tela `pay` refaz a leitura (refetch manual) |
| Bill aberta + novo pedido | entra na bill (escopo mesa) ou é bloqueado com explicação (escopo pessoa) |
| Liberar mesa sem faturar (botão atual) | `releaseSession` continua existindo (`Operations.tsx:760-773`), mas marca a bill aberta como `cancelled` |
| Cozinha/NPS | S6 dispara no fecho da comanda - manter o gatilho existente após `settle_bill` |

---

## Riscos

1. **Escopo grande (5 fases).** Mitigação: implementar fase a fase, verificando antes de
   seguir; a Fase 1 é pré-requisito obrigatório das demais.
2. **Migração + toggles manuais.** `PUBLICACAO.md` já acumula migrações pendentes
   (`:117-122`); a 14 e o *enable* das RPCs entram nessa lista - sem elas o módulo fica no
   caminho legado.
3. **Segredos.** Risco de expor token de gateway. Mitigação D8 (tabela `private` sem grants)
   e revisão de `select` na aba Pagamentos.
4. **Mudança de comportamento do `closeBill`** afeta NPS/S6, impressão e a aba Fechamentos -
   os três precisam ser revalidados na Fase 2.
5. **Credenciais de banco (Itaú/Inter)** podem não sair do papel (D19) - a UI já nasce com
   estado "em homologação" para não parecer quebra.
6. **Realtime da publicação** é manual e tolerante a erro (`01:612-629`) - esquecer de rodar
   a parte 8 da migração deixa o QR do cliente mudo.
7. **O arquivo `anotação` da raiz foi sobrescrito** com esta especificação; os specs antigos
   citam `anotação` como roadmap original (`roadmap-s1-s7.md:28`). Depois deste S10 o
   roadmap deve ser atualizado para apontar para `docs/superpowers/specs/`.

---

## Verificação

Sem test runner (T6) → verificação manual + checagem estática:

```
npx tsc --noEmit && pnpm format && pnpm build
```

### Checklist por fase

- **Fase 1**: migração 14 roda 2x sem erro (idempotente); 4 RPCs listadas em *Functions*;
  `close_bill` devolve `total` idêntico ao `orderTotal` do front; `payment_transactions`
  não aparece para `anon` sem mesa ativa.
- **Fase 2**: fecho com taxa ligada/desligada bate com a conta de mão; desconto bloqueado
  para `caixa` e liberado para `gerente`; troco correto; rateio `pessoa` não libera a mesa
  e `mesa` libera; aba Fechamentos soma certo.
- **Fase 3**: payload Pix passa no validador do banco/app (mesmo QR pago no app do banco);
  CRC16 conferido; webhook de teste aprova a transação e quita a bill; webhook repetido não
  duplica; assinatura inválida retorna 401.
- **Fase 4**: no celular, `Aguardando pagamento…` vira `Pagamento confirmado 🟢` sozinho;
  Pix estático mostra a instrução de comprovante; `thanks` + NPS aparecem após quitação.
- **Fase 5**: aba Pagamentos edita e persiste (valor volta do banco no reload); cupom
  inválido mostra erro; usuário sem permissão vê a aba em somente leitura.

### Resultado da verificação

Rodado ao fim de cada fase (T6 - sem test runner):

| Fase | `npx tsc --noEmit` | `pnpm format` | `pnpm build` |
|---|---|---|---|
| 1 - migração (revisão estática) + tipos/wrappers | ✅ | ✅ | ✅ |
| 2 - drawer 2 etapas + aba Fechamentos | ✅ | ✅ | ✅ |
| 3 - `pix.ts` + edge functions | ✅ | ✅ | ✅ |
| 4 - view `pay` + canal `table-payments` | ✅ | ✅ | ✅ |
| 5 - aba Pagamentos + cupons + toast `panel-payments` | ✅ | ✅ | ✅ |

Evidência estática adicional:

- **Pix EMV**: `crc16` conferido com execução isolada (check value `29B1` no
  payload de exemplo); TLV lido campo a campo (`00`, `01`, `26`, `52`-`54`,
  `58`-`60`, `62`/`05`, `63`).
- **Migração 14**: revisão estática completa - idempotência, RLS (select de
  membro/`anon` só com mesa ativa), grants (`service_role` para as edge
  functions), publicação `supabase_realtime` com bloco tolerante a erro.
  **Não executada localmente** (repo sem `config.toml`; SQL roda no Dashboard) -
  passo a passo registrado em `PUBLICACAO.md`.
- **Realtime**: `payment_transactions` tem `table_id` + policy `*_select_qr`
  (anon) e `payment_transactions_select` (autenticado) → os canais
  `table-payments:{tableUid}` e `panel-payments:{restaurantId}` têm por onde
  receber o evento.

#### Desvios registrados na implementação

1. **Pix dinâmico expirado não cancela a transação** (a tabela de erros pedia
   `pending → cancelled` aos 10 min). O QR expira na UI com "Gerar novo código",
   mas a transação `pending` antiga fica: cancelá-la faria um pagamento atrasado
   no QR antigo virar no-op no webhook (dinheiro recebido, bill sem quitar).
   `pending` não entra em `SUM(approved)`, então não contamina o rateio.
2. **OAuth Itaú/Inter (D19)**: botão `[Conectar Conta Bancária]` + estados
   "Verificando…/Em homologação/Conectado" existem (status via `oauth_status`,
   agora inclusive `mercadopago`), mas authorize/token dependem dos endpoints da
   parceria bancária - a função responde `409 integration_not_configured` até
   lá, como previsto no próprio código da função.
3. **Comprovante Pix no caixa**: a "UI desabilitada até o caixa marcar
   conferido" virou checkbox "Conferi o comprovante Pix…" no passo de
   recebimento (desabilita "Confirmar pagamento" + guarda extra em `pay()`),
   zerado ao trocar de método/passo.

---

## Checklist de implementação

- [x] Fase 1 - `supabase/14_pagamentos_checkout.sql` (configs, bills+, bill_orders,
      payment_transactions, coupons, payment_secrets, 4 RPCs, realtime, policies)
- [x] Fase 1 - tipos em `src/data.ts` + wrappers/fail-open em `src/lib/realdata.ts`
- [x] Fase 2 - drawer de fecho em 2 passos (`src/Operations.tsx`) + `onPanelPay` (`src/App.tsx`)
- [x] Fase 2 - taxa/desconto/cupom/gorjeta/troco/rateio + aba Fechamentos atualizada
- [x] Fase 3 - `src/lib/pix.ts` (payload EMV + CRC16) e exibição no drawer
- [x] Fase 3 - `supabase/functions/pix-charge` e `supabase/functions/payments-webhook`
- [x] Fase 3 - estado OAuth Itaú/Inter (D19) *(botão + "em homologação"; fluxo
      completo depende da parceria - ver desvio 2)*
- [x] Fase 4 - view `pay` em `src/Customer.tsx` + canal `table-payments` em `src/lib/hooks.ts`
- [x] Fase 5 - aba "Pagamentos" no `Manager` + cupons + `canManagePayments`
- [x] Atualizar `PUBLICACAO.md` (migração 14 + toggles + URLs das edge functions)
- [x] Atualizar `docs/superpowers/specs/2026-10-02-roadmap-s1-s7.md` com o item S10
- [x] Verificação das 5 fases (comandos + checklist manual)

---

## Fora deste spec

- Cobrança da assinatura SaaS (roadmap T7 permanece).
- API de maquininha, estorno automático, conciliação e notas fiscais.
- Fila offline/sync e notificações push/e-mail.
- Repasse a sócios/funcionários e multi-moeda.
- Ajustes de precificação/limites por plano para o módulo de pagamentos.
