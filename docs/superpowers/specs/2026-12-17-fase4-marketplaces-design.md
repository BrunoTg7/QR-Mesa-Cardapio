# Fase 4 — Integração com Marketplaces (iFood primeiro)

**Data:** 2026-12-17
**Status:** ESPECIFICAÇÃO DE ARQUITETURA (design). **Não implementada** — depende de credenciais de parceiro iFood (Fase 4.0).
**Origem:** Opção C de `docs/analise-melhorias-cardapio.md`.
**Regra:** este documento é o desenho. Só vira código depois do "gostei" do dono + credenciais iFood.

---

## 1. Contexto e objetivo

Hoje o restaurante recebe pedidos de **delivery próprio** (QR da mesa → `delivery_orders` → KDS/TV). Marketplaces (iFood, Rappi, Uber Eats) obrigam o restaurante a **redigitar** o pedido num sistema paralelo — erro e atraso.

**Objetivo da Fase 4:** pedidos dos marketplaces caem **direto no KDS/TV** do restaurante (sem redigitar), o cardápio sincroniza do QR Mesa para o iFood, e o status volta para o marketplace. O restaurante opera **uma tela só** (próprio + marketplace).

### Metas
1. Receber pedidos do iFood em tempo real → KDS/TV/caixa.
2. Sincronizar cardápio (categorias, produtos, preços, disponibilidade, fotos, complementos) do QR Mesa → iFood.
3. Sincronizar status (cozinha → iFood; cancelamento iFood → cozinha).
4. Imprimir etiqueta/comanda de cozinha para pedidos de marketplace.
5. Gate de plano: **só Profissional** (flag `marketplaces` já existe no `planLimits.ts`).

### Não-objetivos (agora)
- Rappi/Uber Eats (desenho com **adaptador**; implementa iFood primeiro).
- Logística de entrega do iFood (o iFood resolve entrega própria ou do restaurante; nós focamos no **fluxo do pedido**).
- Conciliação financeira com o marketplace (futuro).

---

## 2. Estado atual (verificado — regra "checa antes de construir")

**Não existe código de marketplace** no repo (grep em `supabase/` e `src/` não achou tabelas/RPCs/integração). O que existe e será **reaproveitado**:

| Peça existente | Como a Fase 4 usa |
|---|---|
| `delivery_orders` + `delivery_order_items` | Pedido operacional de todo pedido (próprio **ou** marketplace) |
| RPC `tv_delivery_orders` (migração 32) + KDS (`Operations.tsx`) | TV/KDS mostra pedidos próprios **e** de marketplace numa tela só |
| RPC `delivery_update_status` | Mudar status → dispara push para o marketplace |
| Padrão `private.payment_secrets` | Tokens OAuth guardados **só no servidor** (schema privado) |
| Edge functions (`delivery-checkout`, `payments-webhook`) | Convenção Deno + `service_role` + CORS para as novas functions |
| `src/lib/printer.ts` (ESC/POS, S7) | Etiquetas/comandas de cozinha dos pedidos de marketplace |
| Flag `marketplaces` (`planLimits.ts`: Básico=false, Profissional=true) | vira o **gate real** (hoje é placeholder fail-open) |
| Padrão "parceria pendente / homologação" (OAuth de banco no `Operations.tsx`) | Mesma UX para a homologação iFood |

---

## 3. Visão da arquitetura

```
                ┌──────────────────────────────────────────────┐
                │            iFood (Partner API)               │
                │     OAuth2 · Cardápio · Order · Kitchen      │
                └───────┬──────────────────────────────┬───────┘
        webhook/polling │                       ▲ menu │ ▲ status
                        ▼                       │      │
        ┌───────────────────────────┐  ┌─────────┴────┐ │
        │  marketplace-webhook      │  │ sync-menu    │ │
        │  + marketplace-order-     │  │ (edge/cron)  │ │
        │    poller (reliability)   │  └─────────┬────┘ │
        └─────────────┬─────────────┘            │      │
                      ▼                          ▼      │
        ┌───────────────────────────┐  ┌─────────────────┤
        │    marketplace_orders     │  │ marketplace_    │ │
        │  (normalizado + link)     │  │ menu_sync       │ │
        └─────────────┬─────────────┘  └─────────────────┘ │
                      │ cria/atualiza                       │
                      ▼                                     │
        ┌───────────────────────────┐                       │
        │     delivery_orders       │── status (source='ifood')
        │     (source='ifood')      │                       │
        └─────────────┬─────────────┘                       │
                      │ tv_delivery_orders / KDS            │
                      ▼                                     │
        ┌───────────────────────────┐                       │
        │   KDS / TV / Caixa        │  (pipeline existente) │
        └───────────────────────────┘                       │
                                                            │
   Tokens OAuth: private.marketplace_connections (SÓ servidor, nunca no front)
```

### Princípios de desenho
1. **Adaptador por marketplace** — tabelas são agnósticas (`marketplace = 'ifood' | 'rappi' | ...`); iFood é o 1º adaptador, os outros entram depois sem mudar o esquema.
2. **Reaproveita o pipeline operacional** — pedido de marketplace vira um `delivery_orders` (com `source='ifood'`) → mesmo KDS/TV/status. **É o coração do valor: zero redigitação.**
3. **Segredos só no servidor** — tokens OAuth no schema privado (igual `payment_secrets`), nunca no front.
4. **iFood é a autoridade de preço** do pedido de marketplace — nós sincronizamos cardápio/preços **para** o iFood; o registro interno grava o que o iFood cobrou (snapshot), não recalcula do catálogo.
5. **Webhook primário + polling de rede** — webhook em tempo real; um poller agendado reconcilia eventos perdidos (padrão `events:polling` + `events/acknowledgment` do iFood).

---

## 4. Modelo de dados

### 4.1 `public.marketplace_connections`
Uma linha por (restaurante, marketplace). Guarda credenciais OAuth2 **no servidor**.

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | uuid PK | |
| `restaurant_id` | uuid FK restaurants | |
| `marketplace` | text | `'ifood'` (check, extensível) |
| `status` | text | `pendente_homologacao` \| `conectado` \| `erro` |
| `external_merchant_id` | text | id da loja no marketplace |
| `client_id` / `client_secret` | text | credencial do app (server-side) |
| `access_token` / `refresh_token` | text | **só servidor**; nunca saem no front |
| `expires_at` | timestamptz | refresh automático |
| `last_error` | text | último erro de sync/conexão |
| `connected_at` / `created_at` / `updated_at` | timestamptz | |

- `unique (restaurant_id, marketplace)`.
- **RLS:** membro (dono/gerente) lê o `status` (não os tokens). Tokens só via `service_role`/edge functions. Anon não vê nada.

### 4.2 `public.marketplace_orders`
Pedido normalizado do marketplace (metadata + link ao pedido operacional).

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | uuid PK | |
| `restaurant_id` | uuid FK | |
| `connection_id` | uuid FK connections | |
| `marketplace` | text | `'ifood'` |
| `external_order_id` | text | id do pedido no iFood |
| `delivery_order_id` | uuid FK delivery_orders | **link ao pedido operacional** (KDS/TV) |
| `customer_name` / `customer_phone` | text | como o marketplace manda |
| `items_snapshot` | jsonb | itens normalizados (nome/preço/qtd/complementos) |
| `subtotal_cents` / `delivery_fee_cents` / `total_cents` | int | **o que o iFood cobrou** (autoridade) |
| `status` | text | status no marketplace |
| `internal_status` | text | status espelhado do `delivery_orders` |
| `raw_payload` | jsonb | payload cru (auditoria/reprocesso) |
| `acknowledged_at` | timestamptz | quando confirmamos o evento ao iFood |
| `created_at` / `updated_at` | timestamptz | |

- `unique (marketplace, external_order_id)` — idempotência (webhook repetido não duplica).
- **RLS:** membro lê; anon não.

### 4.3 `public.marketplace_menu_sync`
Mapeamento item local ↔ item no marketplace + estado de sync.

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | uuid PK | |
| `restaurant_id` / `marketplace` | | |
| `entity_type` | text | `'category'` \| `'product'` \| `'extra'` |
| `local_id` | uuid | id no QR Mesa (category/product/extra) |
| `external_id` | text | id no iFood |
| `external_parent_id` | text | (produto → categoria no iFood) |
| `sync_status` | text | `synced` \| `pending` \| `error` |
| `last_synced_at` / `last_error` | | |
| `created_at` / `updated_at` | | |

- `unique (marketplace, entity_type, local_id)`.

### 4.4 Alteração em `delivery_orders`
- `source text not null default 'own'` — `'own'` \| `'ifood'` \| ...
- `marketplace_order_id uuid` (FK `marketplace_orders`, nullable).
- `zone_id` já é nullable e `delivery_fee_cents` default 0 → pedido de marketplace entra com `zone_id=null`, `source='ifood'`. (A taxa é a do iFood, gravada em `marketplace_orders`.)

---

## 5. Edge functions

| Function | Disparo | Responsabilidade |
|---|---|---|
| **`marketplace-webhook`** | iFood chama (evento de pedido) | Valida origem/assinatura; normaliza; upserta `marketplace_orders`; **cria/atualiza `delivery_orders`** (→ KDS/TV); trata cancelamento; faz `acknowledgment` ao iFood |
| **`marketplace-order-poller`** | cron (30–60s) | Rede de segurança: `GET /order/v1.0/events:polling` puxa eventos não recebidos via webhook; reconcilia; `POST /order/v1.0/events/acknowledgment` |
| **`marketplace-sync-menu`** | mudança no cardápio / cron / botão "Sincronizar" | Empurra categorias, produtos (preço, disponibilidade, foto), complementos → iFood; atualiza `marketplace_menu_sync` |
| **`marketplace-print-label`** | pedido novo (auto) ou manual | Imprime etiqueta/comanda de cozinha via `printer.ts` (ESC/POS) |

Todas seguem a convenção existente: Deno, `service_role`, CORS, segredos via env/`private.*`.

---

## 6. Fluxos principais

### 6.1 Conexão (OAuth2 + homologação iFood)
1. Dono abre **Manager → aba "Marketplaces"** (nova, no padrão da aba de pagamentos OAuth).
2. "Conectar iFood" → fluxo OAuth2 de parceiro.
3. **Realidade iFood:** exige parceria do restaurante + aprovação do nosso app (**homologação**) — mesmo estado "parceria pendente" que o OAuth de banco já trata no código.
4. Após autorizar: troca de token → grava em `private.marketplace_connections` (só servidor).
5. UI mostra status: *pendente de homologação* / *conectado* / *erro*. **Token nunca aparece no front.**

### 6.2 Entrada de pedido (iFood → cozinha)
1. Cliente pede no iFood.
2. iFood → `marketplace-webhook` (evento "pedido criado"). *(ou o poller capta)*
3. Valida + normaliza → upserta `marketplace_orders` (idempotente por `external_order_id`).
4. Cria `delivery_orders` (`source='ifood'`, itens + totais **como o iFood cobrou**) + `delivery_order_items`.
5. Pedido **aparece no KDS/TV** (`tv_delivery_orders`) ao lado dos próprios.
6. `marketplace-print-label` imprime a etiqueta (se configurado).
7. `acknowledgment` ao iFood.

### 6.3 Status (cozinha → iFood)
- Staff marca preparando/pronto/saiu/entregue (`delivery_update_status`).
- Se `source='ifood'`: edge function empurra o status ao iFood; espelha em `marketplace_orders.internal_status`.

### 6.4 Cancelamento (iFood → cozinha)
- iFood cancela → webhook → `delivery_orders.status='cancelled'` (+ motivo) → some do KDS/TV.

### 6.5 Cardápio (QR Mesa → iFood)
- Dono edita cardápio (preço, disponibilidade, novo item).
- Gatilho: botão **"Sincronizar com iFood"** (e/ou automático/cron).
- `marketplace-sync-menu` empurra via `marketplace_menu_sync`; iFood reflete o cardápio.

---

## 7. Segurança
- **Tokens OAuth** só no schema privado (`marketplace_connections`); nunca em resposta ao front nem em log.
- **Validação de webhook:** assinatura/origem do iFood (segredo compartilhado ou mTLS, conforme o modelo do iFood) — rejeita inválido.
- **Gate de plano no servidor:** edge functions + RPCs checam `restaurants.plan` antes de conectar/sincronizar. A flag `marketplaces` (`planLimits.ts`) é a fonte; o gate é **server-side**, não só UI.
- **Nenhum segredo no front** (mesma regra do Mercado Pago).

## 8. Gate de plano
- `marketplaces`: Básico=`false`, Profissional=`true` (já no `planLimits.ts`).
- UI: aba "Marketplaces" para Básico mostra o upgrade já pronto em `UPGRADE_MESSAGES.marketplaces` ("Integração com marketplaces é exclusiva do Plano Profissional.").
- Servidor: rechça o plano em toda edge function/RPC de marketplace.

## 9. Regras inegociáveis (AGENTS.md) aplicadas à Fase 4
- **Preço/total do pedido de marketplace:** o iFood é a autoridade (nós sincronizamos cardápio/preços **para** ele). O registro interno grava **o que o iFood cobrou** (snapshot do webhook validado servidor-a-servidor) — não recalcula do catálogo próprio. A regra "recalcula no servidor" vale para o delivery **próprio** (não confiar no input do cliente); no marketplace, a fonte é o webhook validado.
- **Pedido grava cópia de nome/preço** — pedido de marketplace antigo não muda se o cardápio mudar depois.
- **Validação de permissão/plano no servidor** (nunca só no front).
- **Segredos nunca no front.**

## 10. Notas iFood (confirmar com credenciais na implementação)
- **Partner API:** OAuth2 (`oauth/token` emite access token); módulos Restaurant, Cardápio, Order, Kitchen.
- **Eventos de pedido:** webhook (tempo real, recomendado p/ integradores multi-merchant) **e** polling (`GET /order/v1.0/events:polling` + `POST /order/v1.0/events/acknowledgment`). Pesquisa indica que polling+ack é o padrão confiável na prática → desenho usa **webhook como primário + poller como rede**.
- **Cardápio:** categorias, produtos, **complementos** (a sync é o que reflete nosso cardápio no app).
- **Homologação:** iFood exige parceria do restaurante + aprovação do app antes de produção (estado "parceria pendente", igual OAuth de banco).
- **Endpoints/campos/payloads exatos:** confirmar na implementação com as credenciais de parceiro (esta spec é arquitetural).

---

## 11. Plano de implementação por fase

### Fase 4.0 — Pré-requisitos (dono)
- Conta de parceiro iFood + app (`client_id`/`secret`) + parceria/homologação do restaurante.
- Definir com o iFood: webhook vs polling (desenho suporta os dois).

### Fase 4.1 — MVP: entrada de pedido (iFood → cozinha)
- Migração: `marketplace_connections`, `marketplace_orders`, colunas `source`/`marketplace_order_id` em `delivery_orders`.
- Edge: `marketplace-webhook` (recebe, normaliza, cria `delivery_orders`, ack) + `marketplace-order-poller`.
- KDS/TV mostra pedidos de marketplace (reaproveita `tv_delivery_orders`).
- UI: aba "Marketplaces" no Manager + fluxo OAuth2 + status de homologação.
- Testes: pgTAP (tabelas/RLS/idempotência/gate de plano) + unit (normalização).

### Fase 4.2 — Status + cancelamento
- Push de status ao iFood (hook em `delivery_update_status` para `source='ifood'`).
- Cancelamento iFood → cancela pedido interno.
- Testes.

### Fase 4.3 — Cardápio (QR Mesa → iFood)
- Migração: `marketplace_menu_sync`.
- Edge: `marketplace-sync-menu`.
- UI: botão "Sincronizar com iFood" + estado de sync por item.
- Testes.

### Fase 4.4 — Etiquetas/impressão
- Edge: `marketplace-print-label` (reaproveita `printer.ts`).
- Auto-impressão em pedido novo.

### Fase 4.5 — Outros marketplaces (futuro)
- Adaptadores Rappi/Uber Eats (mesmas tabelas, novo adaptador + conexão).

---

## 12. Estratégia de testes
- **pgTAP:** tabelas, RLS (membro vs anon; tokens protegidos), idempotência de `marketplace_orders`, gate de plano, mapeamento de status, cancelamento.
- **Unit:** normalização de payload (fixture por marketplace), mapeamento de sync de cardápio.
- **Integração (sandbox de homologação iFood):** ponta a ponta — pedido entra, status volta, cardápio sincroniza.

## 13. Decisões que precisam do dono
1. **Conta de parceiro iFood:** já tem? (a homologação pode demorar — é o maior risco de prazo.)
2. **Webhook vs polling:** o iFood exige/prefere qual? (desenho suporta os dois.)
3. **Quais marketplaces depois do iFood?** (Rappi? Uber Eats?)
4. **Etiquetas:** auto-imprimir todo pedido de marketplace ou manual?
5. **Conciliação financeira** com o marketplace entra no escopo ou fica pra depois?
6. **Gate de plano:** marketplaces continua só no Profissional (como está no `planLimits.ts`)?

## 14. O que este documento NÃO é
- Não é implementação (nenhum código ainda). Depende das credenciais iFood (Fase 4.0).
- Não crava endpoints/campos exatos do iFood (confirmar na implementação).
- É o **desenho a revisar e aprovar**; depois vira plano de implementação (`writing-plans`) e código.
