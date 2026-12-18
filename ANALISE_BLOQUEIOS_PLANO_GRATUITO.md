# Análise: Onde Deve Ter Bloqueio Real no Sistema

> **Correção importante (2026-12)**: esta análise substitui a versão anterior.
> A versão antiga propunha bloqueios que **contradiziam decisões já aprovadas**
> (Fase 0 §1.1) e se baseava num plano "gratuito" que **não existe no banco**.

---

## 1. O modelo real do sistema (fatos verificados no código)

| Fato | Fonte |
|------|-------|
| **2 planos pagos**: Básico (R$ 49,90) e Profissional (R$ 89,90) | `lib/subscription.ts` → `PLAN_OPTIONS` |
| **"Grátis" = trial de 7 dias** (status `teste` + `trial_ends_at`) | `subscriptionState()` |
| **Não existe plano "gratuito" no banco** | `01_schema.sql` → `plan check ('basico','profissional')` |
| **Limite de mesas JÁ EXISTE**: 15 ativas no Básico, ilimitado no Profissional | `tableLimit()` + guard no Cashier + `PlanLimitModal` |
| **Gate já existe**: pedido pelo garçom exige Profissional | Fase 2 (migração 30 + gate no painel) |
| **Bloqueio de assinatura vencida/suspensa já existe** (modo consulta) | `PlanBlockedBanner` + `planBlocked` em todas as seções |

## 2. Decisões suas que a análise NÃO pode contrariar (Fase 0 §1.1)

> **"TV, chamar garçom, delivery, adicionais e equipe/painéis nos DOIS planos;
> só no Profissional: pedido pelo garçom."**

Ou seja: **não é correto** bloquear TV, adicionais, delivery ou chamar-garçom
por plano. Esses recursos foram PROMETIDOS para os dois planos. A matriz
antiga que sugeria bloqueá-los no "gratuito" foi descartada.

---

## 3. O que JÁ está bloqueado e funcionando hoje ✅

### 3.1 Por assinatura (vencida/suspensa → modo consulta)
| Bloqueio | Onde |
|----------|------|
| Todas as mutações do painel (produtos, mesas, equipe, cupons) | `planBlocked` propagado do App |
| Cardápio do cliente trava o envio do pedido | `Customer.tsx` |
| Garçom não envia pedido | `Garcom.tsx` |
| Caixa não edita mesas nem lança pagamentos | `Cashier.tsx` |
| Delivery não salva settings/zonas/pausa | `Operations.tsx` (DeliveryTab) |
| QR Studio não exporta/imprime/salva | `QrStudio.tsx` |
| Equipe não gerencia | `Manager.tsx` (`canManageTeam`) |
| Configurações não salvam | `Settings.tsx` |

### 3.2 Por plano (hard limits no servidor)
| Limite | Plano | Onde valida |
|--------|-------|-------------|
| 15 mesas ativas | Básico | RPC do banco + `tableLimit()` no Caixa |
| Pedido pelo garçom | Só Profissional | Migração 30 (RPC valida `plan` no servidor) |
| Régua de pedidos por mesa | Todos | Migração 22 (servidor) |

**Regra inegociável do projeto**: validação de permissão/limite de plano
**SEMPRE no servidor** — o front é só espelho.

---

## 4. Gaps reais encontrados (o que FALTA validar no servidor)

### 🔴 GAP 1 — Zonas de delivery sem limite no servidor
O `DeliveryTab` permite criar zonas ilimitadas em qualquer plano.
Se você quiser limitar (ex.: 5 zonas no Básico), precisa de:
- RPC `delivery_save_zone` validando o count no servidor (como faz o guard de mesas)
- Front só espelha o erro

**Status**: front já tem `canAddDeliveryZone()` pronto em `planLimits.ts`, falta o servidor.

### 🔴 GAP 2 — Gate de pedido-garçom: conferir cobertura
O gate existe na migração 30, mas vale conferir se TODOS os caminhos de
criação de pedido pelo garçom passam por ela (não há caminho legado).

### 🟡 GAP 3 — SuperAdmin pode criar restaurante com planos fora da lista
O check constraint cobre, mas a UI do SuperAdmin deve refletir só os 2 planos.

---

## 5. Matriz PROPOSTA (pendente da SUA decisão)

Como não existe plano gratuito, as opções de negócio são:

### Opção A — Manter como está (recomendada para lançar)
- Trial 7 dias com tudo do Básico
- Básico: 15 mesas, tudo liberado (decisão §1.1)
- Profissional: ilimitado + pedido-garçom (+ futuro marketplaces)
- **Nada mais a implementar** — o que existe já é justo e coerente

### Opção B — Criar diferencial premium REAL (mudança de produto)
Se você quiser mais separação entre Básico e Profissional, os candidatos
com maior valor percebido (que hoje não são promessa de §1.1):

| Recurso | Básico | Profissional |
|---------|--------|--------------|
| Molduras temáticas de QR | 5 básicas | Todas (20) |
| Estilos de QR | 5 básicos | Todos (10) |
| Exportação SVG / PNG transparente | ❌ | ✅ |
| Mesas | 15 | Ilimitado |
| Zonas de delivery | 5 | Ilimitado |
| Marketplaces (iFood — Fase 4) | ❌ | ✅ |
| Relatório por canal exportável | ❌ | ✅ |

**Esforço**: migração para registrar a matriz + RPCs de validação + front.
**Risco**: clientes Básicos atuais perdem recursos → comunicar antes.

### Opção C — Plano gratuito permanente (freemium de verdade)
Criar um 3º plano no banco (`gratuito`) com limites duros (5 mesas, 1 zona,
QR básico, sem exportar PDF). **Esforço alto**: migração + RPCs + checkout +
landing + testes. Só vale se a estratégia for capturar volume de auto-serviço.

---

## 6. Recomendação — **DECIDIDO: Opção A (2026-12)**

> ✅ **Dono escolheu a Opção A** — manter como está.
> Consequência: **nada mais de bloqueio por plano** é implementado agora.
> O bloqueio real do sistema é o de **assinatura vencida/suspensa** (modo
> consulta), que já está completo e testado. TV, chamar garçom, delivery,
> adicionais, equipe/painéis, molduras, estilos de QR e cores continuam
> liberados nos dois planos — **nenhum pagante perde recurso**.

1. **Agora**: manter Opção A. O bloqueio real do sistema é o de assinatura
   (vencida/suspensa) — e ele está completo e testado.
2. **Fechado no servidor**: adicionar o guard de zonas de delivery (GAP 1)
   **somente se** você decidir limitar zonas no Básico no futuro.
3. **Qualquer nova separação (B ou C)**: só com sua aprovação explícita —
   **nunca tiro recurso de pagante sem você aprovar**.

### Matriz efetiva hoje (Opção A)

| Recurso | Trial (7d) | Básico | Profissional |
|---------|-----------|--------|--------------|
| Mesas | 15 | 15 | Ilimitado |
| TV de pedidos | ✅ | ✅ | ✅ |
| Chamar garçom | ✅ | ✅ | ✅ |
| Delivery próprio | ✅ | ✅ | ✅ |
| Adicionais | ✅ | ✅ | ✅ |
| Equipe / painéis | ✅ | ✅ | ✅ |
| Pedido pelo garçom | ❌ | ❌ | ✅ |
| Molduras / estilos QR / cores | ✅ | ✅ | ✅ |
| Marketplaces (Fase 4) | — | — | ✅ (previsto) |

---

## 7. O que foi implementado nesta rodada (seguro)

- `src/lib/planLimits.ts` — helper de limites **fail-open** alinhado ao modelo real (2 planos + trial), com funções prontas para a matriz futura (sem consumidor no momento — Opção A)
- `src/QrStudio.tsx` — bloqueio por **assinatura** (não por plano) em exportações/impressão/salvar + banner "Assinatura bloqueada"; **toda a lógica de plano foi removida** (código morto da matriz descartada)
- `src/Operations.tsx` — `planBlocked` propagado ao QrStudio (prop `restaurantPlan` removida)
- Análise corrigida (este documento) com a decisão A registrada

**Pipeline**: format ✓ typecheck ✓ test (292) ✓ build ✓ test:db (366) ✓
