# Análise de Melhorias — QR Mesa Cardápio

**Data:** 17/12/2026  
**Status:** Planejamento + **Opção A (A1 e A2) IMPLEMENTADAS** (aguardando validação no preview e deploy do dono).  
**Regra de ouro:** antes de criar qualquer funcionalidade, verificar se já existe no sistema e se realmente precisa de melhoria.

---

## 0. Atualização de status (Opção A — A1 e A2)

**Verificação prévia feita (regra de ouro):** a maioria dos itens da Opção A **já existia** no sistema.
O raio-X encontrou: fotos de prato (`products.image` + upload no Manager + exibição no cardápio),
status do pedido (`DeliveryTrackPage` em `/delivery/track/:token`), WhatsApp ("Avisar no WhatsApp"
no KDS), tempo de preparo cadastrável (`delivery_settings.prep_time_min`) e até zonas de entrega
(`delivery_zones` — item da Opção B que já existe).

**O que foi implementado agora (A1 + A2):**

| Item | Onde | Status |
|------|------|--------|
| **A1. Tempo estimado pro cliente** | `delivery_track` devolve `prep_time_min`; `DeliveryTrackPage` mostra "Tempo estimado: ~X min" | ✅ |
| **A2. Cupom no delivery** | Migração `33_delivery_coupon.sql`: colunas `discount_cents/coupon_id/coupon_code`, helper `coupon_resolve`, `delivery_create_order` aceita `p_coupon_code`, `delivery_coupon_preview` (anon) | ✅ |
| **A2. Campo de cupom no front** | `PublicSite.tsx`: campo "Cupom de desconto" + resumo com desconto + total recalculado | ✅ |
| **A2. Cobrança MP com desconto** | Edge `delivery-checkout`: linha de desconto negativa na preferência | ✅ (ver ressalva abaixo) |
| **Testes** | `supabase/tests/22_delivery_coupon.sql` (22 asserções pgTAP) | ✅ |

**Ressalva A2 (pagamento online com cupom):** o Mercado Pago calcula o total pela soma dos `items`.
A implementação usa uma **linha de desconto com `unit_price` negativo** para a cobrança bater
centavo a centavo com o `total_cents` já abatido. Isso é o modo padrão de desconto no Checkout Pro,
mas **não foi possível validar localmente** (sem credenciais MP). Após o deploy, faça **um pedido de
delivery com cupom e pagamento online** para confirmar. Se o MP recusar preço negativo, avisar para ajustar.

**Nada commitado** — aguardando o "gostei" no preview (regra do AGENTS.md).

---

## 1. Contexto

O QR Mesa Cardápio já entrega:

- Cardápio digital por QR Code (mesa ou genérico)
- Estúdio de QR Code com 20 molduras, 12 estilos, exportação PNG 300 DPI / PDF / SVG / ZIP
- Delivery próprio com carrinho persistente e checkout Mercado Pago
- TV de pedidos com toggle Delivery, KDS, Caixa (abas Salão/Delivery)
- Tela do garçom com gate de plano (Básico vs Profissional)
- Bloqueio por assinatura/plano (modo consulta quando suspenso)
- Relatórios financeiros por canal e taxa

Este documento compara o que o sistema já tem com o que o mercado oferece e propõe **3 caminhos de melhoria**, cada um com um **plano de implementação por fase**. Nada aqui deve ser codificado antes de:

1. Conferir no código se a funcionalidade já existe (mesmo que parcialmente).
2. Confirmar com o dono se ela é realmente necessária no momento.

---

## 2. Regra de verificação prévia (checklist obrigatório)

Antes de iniciar qualquer item das 3 opções abaixo, responder:

| Pergunta | Onde verificar | Resposta |
|----------|---------------|----------|
| Já existe no banco? | `supabase/*.sql` | |
| Já existe no front? | `src/` | |
| Já está no backlog/planos? | `docs/superpowers/specs/` e `docs/superpowers/plans/` | |
| O dono pediu isso? | Conversas / AGENTS.md | |
| É bloqueador para delivery próprio? | Negócio | |
| Pode esperar para Fase 4 (marketplaces)? | Negócio | |

Somente após preencher esse checklist é que se passa para o plano de implementação.

---

## 3. As 3 opções de melhoria

### Opção A — Curto prazo: Fechar o ciclo do delivery próprio

**O que é:** Tornar o delivery próprio usável do ponta a ponta sem depender de sistema externo. Foco no cliente final e no restaurante que já usa o QR na mesa.

**O que já existe (não duplicar):**
- Carrinho persistente (`src/lib/deliveryCart.ts`)
- Checkout MP (`supabase/functions/delivery-checkout/index.ts`)
- Confirmação de pagamento (`private.delivery_confirm_payment` na migração 31)
- Aba Delivery no Manager (`src/Operations.tsx` DeliveryTab)
- TV com toggle Delivery (migração 32)

**O que falta / precisa de melhoria:**

| Item | Descrição | Por que é necessário |
|------|-----------|----------------------|
| Fotos dos pratos | Upload de imagem por item do cardápio e exibição na tela do cliente | Cliente decide pelo que vê; sem foto o cardápio parece "texto solto" |
| Tempo estimado de preparo | Campo no item (ex: 20 min) exibido antes de finalizar o pedido | Define expectativa do cliente e reduz ligações |
| Status do pedido para o cliente | Página simples: Recebido → Em preparo → Pronto / A caminho | Cliente não fica no escuro após pagar |
| Cupons de desconto | Código simples validado no servidor antes de criar o pedido | Atração de novos clientes sem marketplace |
| WhatsApp automático ao confirmar | Mensagem ao restaurante com dados do pedido (se TV/KDS estiver desligado) | Garante que o pedido seja visto mesmo sem tela na cozinha |

**Escopo mínimo viável (MVP da Opção A):**
1. Verificar se campo `imagem_url` já existe na tabela de itens (caso contrário, adicionar migração).
2. Verificar se front de cadastro de item já aceita upload (caso contrário, adicionar).
3. Exibir imagem no cardápio público do QR.
4. Adicionar tempo de preparo no item e mostrar no checkout.
5. Página de status do pedido após pagamento (polling simples no Supabase).

---

### Opção B — Médio prazo: Operação profissional de delivery

**O que é:** Entregar comida fora do salão com controle de logística, zona de entrega e operação de cozinha.

**O que já existe (não duplicar):**
- Pedido pelo garçom (migração 30) — serve de base para pedidos de delivery também
- RPCs de delivery (`delivery_create_order`, `delivery_track`, `delivery_update_status`)
- KDS/TV de pedidos

**O que falta / precisa de melhoria:**

| Item | Descrição | Por que é necessário |
|------|-----------|----------------------|
| Zona de entrega e frete | Cadastro de bairros/CEPs com taxa de entrega; validação de cobertura no servidor | Não é possível cobrar frete justo sem saber onde o cliente mora |
| Gestão de entregadores próprios | Cadastro de entregador, status (disponível/ocupado), atribuição de pedido | Sem isso, não se escala delivery próprio |
| Impressão térmica (comanda/cupom) | Integração com impressora ESC/POS para cozinha imprimir pedido automaticamente | Cozinha depende de tela; impressão é mais confiável |
| Controle de estoque básico | Campo "estoque" no item; quando zerar, some do cardápio público | Evita vender item que acabou |
| Limite de raio de entrega | Bloquear pedidos de endereços fora da área de cobertura | Evita entregas inviáveis |

**Escopo mínimo viável (MVP da Opção B):**
1. Migração para tabela `delivery_zones` (bairro, CEP, taxa, ativo).
2. Validação no servidor se o CEP do cliente está dentro de uma zona ativa.
3. Cadastro simples de entregador e atribuição de pedido.
4. Tela de impressão de cupom na cozinha (reutilizar lógica de PrintCard/QRExport se aplicável).

---

### Opção C — Longo prazo: Fase 4 (iFood / marketplaces)

**O que é:** Conectar pedidos de marketplaces externos diretamente no KDS/TV do restaurante, sem digitar duas vezes.

**O que já existe (não duplicar):**
- Arquitetura já esboçada no AGENTS.md: `marketplace_connections`, `marketplace_orders`, `marketplace_menu_sync`
- Edge functions previstas: `marketplace-webhook`, `marketplace-sync-menu`, `marketplace-print-label`
- OAuth2 por marketplace, webhook normalizado

**O que falta / precisa de melhoria:**

| Item | Descrição | Por que é necessário |
|------|-----------|----------------------|
| Conexão com iFood (primeiro) | OAuth2, webhook de pedidos, sincronização de cardápio | Mercado brasileiro; maior volume |
| Normalização de pedido | Converter payload do iFood para o formato interno `private.create_order` | Pedido chega direto no KDS/TV |
| Status bidirecional | Atualizar o marketplace quando o pedido muda de status no restaurante | Cliente do iFood acompanha o pedido |
| Etiqueta de impressão | Imprimir cupom do marketplace na cozinha | Unifica operação (próprio + marketplace) |

**Regras inegociáveis da Fase 4 (do AGENTS.md):**
- Preço/total recalculados no servidor (nunca confiar no preço enviado pelo marketplace)
- Pedido grava cópia do nome/preço (pedidos antigos não mudam)
- Validação de permissão/limite de plano no servidor

**Escopo mínimo viável (MVP da Opção C):**
1. Apenas iFood (não começar com vários marketplaces ao mesmo tempo).
2. Webhook que recebe pedido → grava em `marketplace_orders` → dispara no KDS/TV.
3. Sincronização simples de cardápio (ativar/desativar itens).
4. Atualização de status de volta para o iFood.

---

## 4. Plano de implementação por fase (apenas planejamento)

### Fase 0 — Validação (antes de qualquer código)

| Atividade | Responsável | Critério de saída |
|-----------|-------------|-------------------|
| Preencher checklist da seção 2 para cada item escolhido | Dev + Dono | Checklist preenchido |
| Definir qual opção (A, B ou C) será executada primeiro | Dono | Decisão registrada |
| Aprovar desenho/UI no preview (se houver UI) | Dono | "Gostei" registrado |

> **Regra do AGENTS.md:** nunca pushar UI antes do "gostei". Push = deploy no Vercel.

---

### Fase 1 — Curto prazo (Opção A): Fechar o ciclo do delivery próprio

| Etapa | O que fazer | Verificar antes |
|-------|-------------|-----------------|
| 1.1 | Migração: adicionar `imagem_url` e `tempo_preparo_min` na tabela de itens | Conferir se colunas já existem em `supabase/*.sql` |
| 1.2 | Front: upload de imagem na tela de cadastro/edição de item | Conferir se já existe upload de arquivo em `src/` |
| 1.3 | Front: exibir foto do prato no cardápio público do QR | Conferir se o cardápio público já renderiza itens com imagem |
| 1.4 | Front: mostrar tempo estimado de preparo no checkout/carrinho | Conferir se carrinho já exibe dados do item |
| 1.5 | Front: página de status do pedido após pagamento (polling) | Conferir se já existe tela de confirmação de pagamento |
| 1.6 | Backend: validação de cupom de desconto no `create_order` | Conferir se RPC `private.create_order` já existe (migração 30) |

**Entrega esperada:** cliente escaneia QR, vê foto do prato, sabe quanto tempo vai demorar, paga e acompanha o status do pedido.

---

### Fase 2 — Médio prazo (Opção B): Operação profissional de delivery

| Etapa | O que fazer | Verificar antes |
|-------|-------------|-----------------|
| 2.1 | Migração: tabela `delivery_zones` (bairro, CEP, taxa, ativo) | Conferir se já existe tabela de zonas no banco |
| 2.2 | Backend: validar CEP do cliente contra zonas ativas antes de criar pedido | Conferir se `delivery_create_order` já aceita endereço |
| 2.3 | Front: cadastro de entregador próprio (nome, telefone, status) | Conferir se já existe tabela/CRUD de entregadores |
| 2.4 | Front: atribuição de pedido a entregador | Conferir se pedido de delivery já tem campo de entregador |
| 2.5 | Front: tela de impressão de cupom na cozinha (reutilizar PrintCard) | Conferir se já existe impressão térmica ou se é só tela |
| 2.6 | Front: campo de estoque no item; esconder do cardápio quando zerar | Conferir se tabela de itens já tem campo de estoque |

**Entrega esperada:** restaurante controla zona de entrega, cobra frete, atribui entregador e imprime cupom na cozinha.

---

### Fase 3 — Longo prazo (Opção C): Fase 4 (iFood / marketplaces)

| Etapa | O que fazer | Verificar antes |
|-------|-------------|-----------------|
| 3.1 | Migração: tabelas `marketplace_connections`, `marketplace_orders`, `marketplace_menu_sync` | Conferir se já existem (esboço no AGENTS.md) |
| 3.2 | Edge function: `marketplace-webhook` (recebe pedido do iFood) | Conferir se functions já deployadas no projeto correto |
| 3.3 | Backend: normalizar pedido do iFood → `private.create_order` | Conferir se `plan_required` e validação de plano já estão ativos |
| 3.4 | Edge function: `marketplace-sync-menu` (ativar/desativar itens) | Conferir se já existe sincronização de cardápio |
| 3.5 | Front: painel de conexão com marketplace (conectar/desconectar iFood) | Conferir se já existe tela de integrações |
| 3.6 | Edge function: `marketplace-print-label` (etiqueta de cozinha) | Conferir se impressão de etiqueta já existe |

**Entrega esperada:** pedidos do iFood chegam direto no KDS/TV do restaurante, sem digitação dupla.

---

## 5. Matriz de decisão (ajuda o dono a escolher)

| Critério | Opção A (Curto) | Opção B (Médio) | Opção C (Longo) |
|----------|-----------------|-----------------|-----------------|
| Valor imediato para o restaurante | Alto | Médio | Baixo (agora) |
| Complexidade de implementação | Baixa | Média | Alta |
| Depende de hardware externo? | Não | Sim (impressora térmica) | Não (apenas webhook) |
| Depende de parceiro externo? | Não | Não | Sim (iFood etc.) |
| Bloqueador para delivery próprio? | Não (fecha o ciclo) | Sim (operação real) | Não (expansão) |
| Recomendação | **Começar por aqui** | Depois da A | Só depois de A e B |

**Recomendação:** executar **Opção A primeiro**. Só passar para B quando o delivery próprio estiver fechado e funcionando. Só passar para C (marketplaces) quando A e B estiverem estáveis — caso contrário, o restaurante vai receber pedidos de marketplace que não consegue operar direito.

---

## 6. Regras inegociáveis (do AGENTS.md, manter em qualquer fase)

- Preço e total sempre recalculados no servidor.
- Pedido grava cópia do nome e preço (pedidos antigos não mudam).
- Validação de permissão e limite de plano no servidor (nunca só no front).
- Bloqueio real por assinatura: assinatura vencida/suspensa = modo consulta, sem exportação nem burla.
- Mensagem de bloqueio: "Assinatura bloqueada — assine para religar o cardápio e voltar a editar."
- Nunca commitar `.env.example`; nenhuma chave de Mercado Pago no front.
- Push = deploy no Vercel; nunca pushar UI antes do "gostei" no preview.

---

## 7. Próximos passos (apenas planejamento)

1. Dono escolhe a opção (A, B ou C) ou combina partes delas.
2. Para cada item da opção escolhida, preencher o checklist da seção 2.
3. Se aprovado, escrever o plano detalhado (skill `writing-plans`) e só então iniciar implementação.
4. Pipeline deve ficar verde antes de qualquer commit: `pnpm format \| typecheck \| build \| test` + `pnpm test:db` com Docker.

---

**Este documento é apenas especificação e planejamento. Nenhuma linha de código de implementação foi alterada por causa dele.**
