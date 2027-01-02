# Modo consulta com assinatura bloqueada + banner de assinatura

- **Data**: 2026-10-18
- **Status**: aprovado em conversa (2 decisões do produto, seções 2 e 3)
- **Substitui**: gate de tela cheia (`SubscriptionGate`) como fluxo do painel bloqueado
- **Depende de**: reconciliação do Mercado Pago (spec 2026-10-17) - `verifySubscription`,
  `startPlanCheckout` e as mensagens de `subscription.ts`

## 1. Problema

Com `status` vencido (trial expirado) ou suspenso (inadimplente), o `App` renderiza
`SubscriptionGate` - tela cheia em todas as rotas privadas. Consequências observadas
em teste local (2026-10-18):

1. **Beco sem saída**: o dono não vê nem os próprios dados (cardápio, pedidos, mesas);
2. **Sem caminho de compra**: o único botão que abre o checkout (`Assinar`, do card
   Assinatura em Configurações) fica atrás do próprio gate;
3. **"Ver planos" não converte**: leva à landing `/planos`, cujos cards levam a
   `/cadastro?plano=…` - fluxo de novos usuários, não de reativação.

## 2. Modelo de acesso (decisão do produto)

`subscriptionBlocked` deixa de bloquear rota e vira **flag de modo consulta**
(`planBlocked`): o painel abre sempre; o que muda é o que se pode fazer nele.

- **Imposição na UI**: a leitura-só é aplicada nos componentes do painel.
  Trade-off aceito explicitamente: quem chamar a API direto com a sessão consegue
  escrever (RLS não checa assinatura em escrita).
- **A proteção real continua no banco**: com assinatura bloqueada, a view
  `restaurants_public` exclui o restaurante - o cliente não vê o cardápio nem faz
  pedido. Dano residual de escrita de um dono bloqueado: nenhum relevante.

## 3. Superfície consulta × viva

| Área | Com assinatura bloqueada |
|---|---|
| Cardápio (produtos, categorias) | consulta; criar/editar/excluir desabilitado |
| Customer (CRM) | consulta |
| Manager (mesas, comandas) | consulta |
| Notificações | consulta |
| Config → aba Restaurante (slug, tema, marca, pagamentos, mesas) | consulta (form desabilitado + aviso) |
| Config → abas Conta e Segurança (perfil, senha, MFA) | **viva** - a conta é do usuário |
| Card Assinatura (aba Conta) | **vivo** - status + `Assinar` (checkout MP) + `Verificar pagamento` |
| Cozinha (status de pedido) | **viva** - não trava pedido em andamento |
| Caixa (fechamento/pagamento) | **viva** - idem |
| Pedidos novos | não chegam (cardápio público fora - enforcement do banco) |

## 4. Banner de assinatura

Novo `src/PlanBlockedBanner.tsx`, renderizado no shell do painel (abaixo do header,
nas duas rotas privadas: `/app/*` e `/app/config`), enquanto `planBlocked`.

- **Não dispensável** enquanto bloqueado.
- **Texto por estado**:
  - vencido: "Seu período de teste terminou - assine para religar seu cardápio."
  - suspenso: "Assinatura suspensa - regularize o pagamento para religar o acesso."
- **Ações**:
  1. `Assinar por R$ {planPriceLabel(plan)}/mês` → `startPlanCheckout` → redirect ao
     Mercado Pago; durante: "Abrindo checkout..."; erro: mensagem inline no banner
     (mesmos textos do `planCheckoutError`, incluindo "ainda em homologação").
  2. `Já fiz o pagamento` → `verifySubscription(restaurantId)` (throttle de 60s da
     reconciliação); `ativo` → `refreshMembership()` religa tudo sem reload;
     demais outcomes → mensagem do `verifyMessage` no banner.
  3. `Ver planos` (link, `_blank` para a landing `/planos`).
- **Nota**: reusa a máquina `verifyNote` já existente no `App` (limpa quando
  `subscriptionBlocked` vira falso).

## 5. Remoção do gate

- `src/SubscriptionGate.tsx` + `src/SubscriptionGate.test.tsx` - **removidos**.
- `App.tsx`: somem os dois `return <SubscriptionGate …/>` (rotas `/app/*` e
  `/app/config`); o `import` some; `verifyThenRefresh`/`verifyNote` passam a alimentar
  o banner; novo handler `subscribeThenCheckout` espelha o `startCheckout` do Settings.
- `Settings.tsx`: deriva `planBlocked` do próprio `subState` (sem prop nova) e
  desabilita a aba Restaurante quando bloqueado.

## 6. Testes

- `PlanBlockedBanner.test.tsx` (novo): texto por estado; `Assinar` chama o handler e
  mostra "Abrindo checkout..."; `Já fiz o pagamento` chama o verify; nota aparece;
  `Ver planos` navega.
- Settings: cobertura do form desabilitado em consulta (se viável com o padrão
  existente; senão, validação manual documentada).
- Remoção: suites do gate somem junto do componente.

## 7. Fora do escopo (checklist do usuário)

- Publicar `plans-verify` e `plans-checkout`, preencher
  `private.platform_secrets.mp_access_token` - sem isso o `Assinar` responde
  "ainda em homologação" e o `Verificar` responde 404.
- Migração 16 + regeneração dos QRs (pendência anterior, independente).

## 8. Adição (2026-10-18): compra pela landing /planos

O usuário compra pela página de planos, não pelo banner do painel. Os cards de
preço (`Plans`, usados na Home e em `/planos`) ganham o estado `purchase`
(`LandingPurchase`) vindo do `App`:

- **Sessão + dono + assinatura não ativa** → o card vira "Assinar por
  R$ 49,90/mês" / "Assinar por R$ 89,90/mês" e chama o MESMO `runPlanCheckout`
  do banner (preço decidido no servidor via `plans-checkout`; erro aparece
  como `role="alert"` sob o card; em voo, "Abrindo checkout..." travado).
- **Sessão sem permissão de compra** (membro, ou plano já ativo) → "Ir para o
  painel" (`/app/cardapio`) - evita assinatura duplicada.
- **Visitante anônimo** → "Começar teste gratuito" inalterado (cadastro).
- Testes: `PublicSite.test.tsx` (5 casos: cadastro anônimo, assinar por card,
  alerta de erro, busy travado, sem permissão → painel).
