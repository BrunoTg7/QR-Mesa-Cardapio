# Raio-X do Sistema — Telas, Abas e Funcionalidades

**Data:** 17/12/2026  
**Objetivo:** mapear o que já existe em cada tela/aba, separar básico vs avançado, e levantar perguntas para decidir o que melhorar primeiro.  
**Regra aplicada:** antes de criar algo, verificar se já existe no sistema.

---

## 1. Visão geral — telas por grupo

O sistema está organizado em 3 grupos (veja `src/App.tsx`, `allowedByRole`):

| Grupo | Telas | Quem acessa |
|-------|-------|-------------|
| **EXPERIÊNCIA** | Cardápio público, Cliente na mesa | Qualquer cliente (via QR/link) |
| **OPERAÇÃO** | Cozinha (TV), Caixa, Fechamento, Notificações | Cozinha, Caixa, Garçom |
| **GESTÃO** | Financeiro, Manager (9 abas), Garçom, Settings, MenuStudio | Dono/Gerente |

---

## 2. Detalhamento por tela/aba

### A. EXPERIÊNCIA — Cardápio público (`src/PublicSite.tsx`)

**O que já existe:**
- Cardápio público por slug do restaurante (`/cardapio/:slug`)
- Listagem de produtos por categoria com foto, preço, descrição
- Carrinho de compras persistente (`deliveryCart.ts`)
- Escolha entrega vs retirada, zona de entrega, CEP (ViaCEP), endereço
- Pagamento online (Mercado Pago) ou dinheiro na entrega
- Cupom de desconto (A2 — implementado nesta rodada)
- Tempo de preparo na tela de acompanhamento (A1 — implementado nesta rodada)
- Acompanhamento do pedido (`/delivery/track/:token`) com timeline
- WhatsApp automático quando o pedido fica pronto

**O que falta (básico):**
- Fotos dos pratos já existem no cadastro (`products.image`) mas nem todos os restaurantes usam
- Recompra / histórico de pedidos do cliente
- Avaliação de pedido (nota + comentário)
- Programa de fidelidade / cashback

**Perguntas:**
- O cardápio público está sendo usado pelos clientes ou só o QR da mesa?
- Os clientes pedem pelo cardápio público ou só pelo QR da mesa?
- Você quer que o cliente possa salvar o carrinho e finalizar depois?

---

### B. EXPERIÊNCIA — Cliente na mesa (`src/Customer.tsx`)

**O que já existe:**
- Tela do cliente por mesa (`/mesa/:id`)
- Visualização do cardápio da mesa com categorias
- Adicionar itens ao carrinho da mesa
- Pedido pelo garçom (envia para cozinha)
- Pagamento Pix na mesa (estático ou dinâmico)
- Compartilhamento da mesa via QR
- Chama garçom (Fase 1)
- GPS de segurança (pedido só aceito se dentro do raio)
- Alerta de valor alto (marca para conferência na cozinha)
- Modo consulta quando assinatura bloqueada

**O que falta (básico):**
- Dividir conta por pessoa (rateio existe no Caixa, não no cliente)
- Adicionais/opcionais no pedido da mesa (já existem no catálogo, verificar se aparecem aqui)
- Histórico de pedidos da mesa

**Perguntas:**
- O cliente usa o celular na mesa para pedir, ou só o garçom anota?
- O pagamento Pix na mesa está sendo usado?
- Você quer permitir que o cliente pague direto pelo celular na mesa (sem passar pelo caixa)?

---

### C. OPERAÇÃO — Cozinha / TV de pedidos (`src/TvOrders.tsx` + aba TV do Manager)

**O que já existe:**
- TV pública em tempo real (`/tv/:token`, sem login)
- Mostra pedidos do salão e delivery (toggle Delivery)
- Status: Recebido → Preparando → Pronto
- Som de aviso quando fica pronto (precisa ativar)
- Pedido some após X segundos (configurável)
- Link da TV configurável no Manager
- Só mostra número/mesa e status (sem telefone, itens, valores — por segurança)

**O que falta (básico):**
- Impressão automática da comanda na cozinha (já existe `printer.ts` S7, mas verificar se está ligado na TV)
- Tela de cozinha dedicada (não só TV genérica)
- Tempo estimado de preparo visível na TV

**Perguntas:**
- A cozinha usa a TV ou prefere comanda impressa?
- A TV fica em um monitor fixo ou em um tablet/celular?
- Você quer que a cozinha possa marcar "preparando" e "pronto" direto na TV, ou só no Caixa/Manager?

---

### D. OPERAÇÃO — Caixa (`src/Cashier.tsx`)

**O que já existe:**
- Abas Salão / Delivery
- Seleção de mesa, abertura de comanda
- Adicionar itens ao pedido (catálogo completo)
- Desconto manual e cupom (só dono/gerente)
- Rateio de conta (D13)
- Múltiplos pagamentos na mesma conta
- Sangria / suprimento
- Impressão de comanda
- PIN de mesa (segurança)
- Novo pedido manual (garçom/caixa)
- Gate de plano (bloqueio por assinatura)

**O que falta (básico):**
- Impressão automática no fechamento (cupom fiscal)
- Integração com maquininha de cartão
- Extrato diário automático

**Perguntas:**
- O caixa usa impressora térmica ou só anota no sistema?
- Você usa maquininha de cartão integrada ou anota à parte?
- O caixa fecha o caixa diariamente no sistema ou só anota no papel?

---

### E. OPERAÇÃO — Fechamento & pagamentos (`src/Closing.tsx`)

**O que já existe:**
- Abas: Caixa (abrir/fechar caixa, sangria/suprimento) e Contas (contas abertas, rateio, descontos)
- Mesas em aberto, valor em aberto, pedidos na conta
- Fechamento de conta, comprovantes
- Rateio por pessoa
- Relatórios de caixa do dia

**O que falta (básico):**
- Cupom de fechamento (impressão automática)
- Fechamento de turno vs fechamento de dia
- Backup de fechamento

**Perguntas:**
- Você fecha o caixa todo dia no sistema?
- Usa sangria/suprimento durante o dia?
- Quer comprovante impresso no fechamento?

---

### F. OPERAÇÃO — Notificações (`src/Notifications.tsx`)

**O que já existe:**
- Lista de notificações de pedidos (novo, preparo, pronto, pago, cancelado, despachado, entregue)
- Marcar como lida / ler todas
- Navegar para cozinha ou caixa conforme o status
- Contador de não lidas

**O que falta (básico):**
- Notificação por push/SMS para o celular do dono
- Notificação quando o delivery sai para entrega

**Perguntas:**
- Você acompanha as notificações no sistema ou prefere ser avisado por WhatsApp/SMS?
- Quer receber aviso quando um pedido fica pronto para entrega?

---

### G. GESTÃO — Financeiro (`src/Finance.tsx`)

**O que já existe:**
- Relatórios por período (Hoje / 7 dias / 30 dias)
- Comparativo com período anterior
- Breakdown por canal (salão/delivery/retirada)
- Mix de pagamento (Pix, dinheiro, cartão)
- Resumo de vendas, faturamento, ticket médio
- Exportação de recibos

**O que falta (básico):**
- Fluxo de caixa projetado
- Relatório por produto mais vendido
- Relatórios exportáveis (Excel/PDF)
- Comparativo mensal/anual

**Perguntas:**
- Você acompanha o faturamento diariamente no sistema?
- Quer saber qual produto vende mais?
- Precisa de relatório para contador (XML/Excel)?

---

### H. GESTÃO — Manager (`src/Operations.tsx`) — 9 abas

| Aba | O que existe | Status |
|-----|-------------|--------|
| **Produtos** | CRUD completo: nome, preço, categoria, foto, estoque, disponível/popular, busca, exportação PDF do cardápio | ✅ Completo |
| **Categorias** | CRUD: criar, renomear, ver produtos por categoria | ✅ Completo |
| **Adicionais** | CRUD: nome, preço, disponível/oculto, vincular a produtos | ✅ Completo |
| **Equipe** | CRUD: adicionar membro, editar papel (dono/gerente/cozinha/caixa), remover | ✅ Completo |
| **QR Codes** | Estúdio completo: 20 molduras, 12 estilos, ajustes finos, exportação PNG 300 DPI / PDF / SVG / transparente / ZIP, modal ampliado | ✅ Completo |
| **Segurança** | GPS obrigatório/opcional, raio em metros, latitude/longitude, alerta de valor alto, PIN de mesa | ✅ Completo |
| **Pagamentos** | Pix estático, Mercado Pago, Itaú, Inter (OAuth), taxa de serviço, gorjeta, cupons | ✅ Completo |
| **TV de pedidos** | Link da TV, tempo de pronto, ativar/desativar, gerar novo link | ✅ Completo |
| **Delivery** | Zonas de entrega, taxa, mínimo, horários, configurações de delivery | ✅ Completo |

**O que falta (básico/avançado):**
- Gestão de entregadores próprios (única lacuna real da Opção B)
- Impressão térmica automática na cozinha (S7 existe como `printer.ts`, verificar integração)
- Controle de estoque já existe (`stock_qty` + trigger de baixa automática)

**Perguntas:**
- Qual aba do Manager você mais usa no dia a dia?
- Alguma aba está difícil de usar ou faltando algo importante?
- Você precisa de entregadores próprios (quem leva o delivery)?

---

### I. GESTÃO — Garçom (`src/Garcom.tsx`)

**O que já existe:**
- Lista de mesas ativas
- Abrir pedido por mesa (gate de plano: só Profissional)
- Enviar pedido para cozinha
- Agrupamento por mesa (pedidos abertos)

**O que falta (básico):**
- Garçom consegue ver o status do pedido da cozinha?
- Garçom consegue fechar conta?

**Perguntas:**
- Você tem garçom dedicado ou o dono/garçom é a mesma pessoa?
- O garçom usa celular ou tablet para anotar pedidos?
- O pedido pelo garçom é usado hoje ou só o cliente pelo QR?

---

### J. GESTÃO — Settings (`src/Settings.tsx`)

**O que já existe:**
- Abas: Conta, Segurança, Restaurante
- Alterar senha, MFA (autenticação de 2 fatores)
- Perfil do restaurante (nome, slug, cor, logo)
- Plano e assinatura (checkout transparente)
- Verificar assinatura

**O que falta (básico):**
- Não identificadas lacunas críticas

---

### K. GESTÃO — MenuStudio (`src/MenuStudio.tsx`)

**O que já existe:**
- Passo a passo para publicar o cardápio
- Identidade visual (cores, fonte, logo, banner)
- Tema do cardápio público
- Compartilhamento do link do cardápio

**O que falta (básico):**
- Não identificadas lacunas críticas

---

## 3. Classificação: Básico vs Avançado

### Básico (precisa estar 100% antes de anything else)

| Funcionalidade | Status | Onde |
|----------------|--------|------|
| Cardápio com produtos/categorias | ✅ Existe | Manager > Produtos/Categorias |
| Adicionais nos produtos | ✅ Existe | Manager > Adicionais |
| Pedido pelo QR da mesa | ✅ Existe | Customer |
| Pedido pelo garçom | ✅ Existe | Garcom (só Profissional) |
| Pagamento na mesa (Pix) | ✅ Existe | Customer |
| Caixa (abrir/fechar conta) | ✅ Existe | Cashier / Closing |
| Fechamento de caixa | ✅ Existe | Closing |
| TV de pedidos | ✅ Existe | TvOrders / Manager > TV |
| Delivery próprio | ✅ Existe | Manager > Delivery / PublicSite |
| Estúdio de QR Code | ✅ Existe | Manager > QR Codes |
| Assinatura e planos | ✅ Existe | Settings / planMatrix |
| Segurança (GPS, valor alto, PIN) | ✅ Existe | Manager > Segurança |

### Avançado (pode esperar)

| Funcionalidade | Status | Onde |
|----------------|--------|------|
| Gestão de entregadores próprios | ❌ Não existe | — (única lacuna da Opção B) |
| Impressão térmica automática cozinha | ⚠️ Existe `printer.ts` | Verificar integração |
| Controle de estoque | ✅ Existe | `stock_qty` + trigger |
| Relatórios avançados | ✅ Existe (básico) | Finance |
| Avaliação de pedido | ❌ Não existe | — |
| Programa de fidelidade | ❌ Não existe | — |
| Marketplaces (iFood) | ❌ Não existe | Fase 4 (espec escrita) |
| Recompra / histórico cliente | ❌ Não existe | — |

---

## 4. Perguntas para você (responda as que fizerem sentido)

### Sobre o uso diário
1. Qual tela/aba você mais usa no dia a dia do restaurante?
2. Alguma tela está confusa ou faltando algo que você precisa todo dia?
3. Você usa o sistema no celular, tablet ou computador?

### Sobre delivery
4. Você faz delivery com entregador próprio ou só retirada no balcão?
5. Se tem entregador, quantos e como você controla quem leva cada pedido?
6. A zona de entrega (raio/bairros) já está configurada ou precisa de ajuste?

### Sobre cozinha e caixa
7. A cozinha usa a TV de pedidos ou prefere comanda impressa?
8. O caixa fecha todo dia no sistema ou anota à parte?
9. Você usa maquininha de cartão ou só Pix/dinheiro?

### Sobre gestão
10. Você acompanha os relatórios financeiros (faturamento, ticket médio)?
11. Qual produto vende mais? Você saberia dizer pelo sistema hoje?
12. Tem equipe (garçom/cozinha/caixa) usando o sistema ou é só você?

### Sobre o que melhorar primeiro
13. Se pudesse melhorar apenas UMA coisa no sistema agora, qual seria?
14. Tem algum cliente reclamando de algo (difícil de pedir, pagamento, acompanhamento)?
15. O cardápio público (via link/QR de entrada) é usado ou só o QR da mesa?

---

## 5. Próximos passos sugeridos (não vou implementar nada ainda)

Com base nas suas respostas, posso:
1. Priorizar o que é **básico e está faltando** (corrigir primeiro)
2. Planejar o que é **avançado** (fazer depois)
3. Fazer o **commit push do A1/A2** (já implementados) com seu "gostei"
4. Escrever o plano de implementação do que decidir

Qual dessas áreas você quer focar primeiro? Ou prefere responder algumas das perguntas acima para eu montar o plano?
