# QR Mesa Cardápio — Estado Atual do Sistema (Dez/2026)

> Documento único para **contexto completo** — ideal para enviar a uma IA e pedir sugestões de melhoria, priorização de backlog ou auditoria.

---

## 1. Visão Geral do Produto

**QR Mesa Cardápio** = SaaS de cardápio digital por QR Code + gestão de restaurante.

- **Público-alvo:** restaurantes, bares, lanchonetes (1 loja = 1 tenant).
- **Fluxo principal:**
  1. Dono monta o cardápio no painel (produtos, categorias, preços, estoque, fotos, janelas de venda).
  2. Imprime QR Codes das mesas (cada QR já codifica `mesa_id` + `segredo` anti-fraude).
  3. Cliente escaneia → abre cardápio no navegador (sem app) → faz o pedido.
  4. Pedido cai na **cozinha** em tempo real (KDS: recebeu/preparando/pronto).
  5. **Caixa** fecha a conta: rateio (mesa inteira / por pessoa / partes iguais / valor livre), desconto, cupom, gorjeta, taxa de serviço.
  6. Pagamentos: cartão (checkout transparente Mercado Pago), Pix/boleto (redirect), dinheiro (troco), vale.
  7. **Financeiro/Análise** (dono/gerente): faturamento, ticket médio, produtos, horários de pico, conferência do caixa do dia.
  8. **Gestão do restaurante:** cardápio, categorias, equipe/permissões, QR Codes, segurança, pagamentos, plano.

---

## 2. Stack Técnica

| Camada | Tecnologia |
|--------|------------|
| Frontend | React 19 + Vite 8 + TypeScript 5.7 |
| Estilo | Tailwind CSS v4 (via `@tailwindcss/vite`) — sem `tailwind.config.js` |
| Formatação | oxfmt (single-line types corrompidos na v0.2.0 → usar v0.71.0+) |
| Backend / DB | **Supabase** (PostgreSQL + Auth + Realtime + Edge Functions + Storage) |
| Auth | Supabase Auth (email/senha + MFA opcional) — roles: `dono`, `gerente`, `cozinha`, `caixa` |
| Pagamentos | **Mercado Pago** (checkout transparente cartão no site, Pix/boleto redirect) |
| CI/CD | GitHub Actions → Vercel (push = deploy); `pnpm format && pnpm typecheck && pnpm test && pnpm build` |
| Testes | Vitest (unit: 196 testes) + pgTAP (RLS/migrações, exige Docker) |

**Estrutura chave:**
```
src/
├── App.tsx           # Roteador SPA, sidebar, guardas de role
├── main.tsx          # Entry point, providers, Sentry boundary
├── data.ts           # Tipos centrais (Section, Order, Product, PaymentConfig…)
├── Closing.tsx       # OPERAÇÃO → Fechamento & pagamentos (conta + caixa do dia)
├── Finance.tsx       # GESTÃO → Financeiro & análise (faturamento, produtos, caixa)
├── Operations.tsx    # GESTÃO → Gestão do restaurante (cardápio, equipe, QR, segurança, pagamentos)
├── Cashier.tsx       # OPERAÇÃO → Caixa & mesas (salão em tempo real)
├── Customer.tsx      # Cardápio público do cliente (QR)
├── Kitchen.tsx       # KDS (cozinha/bar)
├── PublicSite.tsx    # Landing, planos, login, cadastro, termos, privacidade
├── lib/
│   ├── realdata.ts   # Funções de dados (RPC, select, mutations)
│   ├── analytics.ts  # Funções puras de análise (faturamento, produtos, horas)
│   ├── closing.ts    # Matemática pura (rateio, desconto, troco, esperado/diferença)
│   ├── receipt.ts    # Montagem + impressão do recibo (58/80 mm)
│   ├── auth.ts       # Auth helpers, membership, MFA
│   ├── backend.ts    # Cliente Supabase (anon + RLS)
│   ├── routes.ts     # Parse/canonicalização de rotas públicas
│   ├── toast.ts      # Store global de toasts
│   └── monitoring.ts # Sentry
supabase/
├── NN_*.sql          # 23 migrações (01_schema … 23_caixa_e_fechamento)
├── tests/NN_*.sql    # pgTAP (RLS + migração 23 = 111 asserções)
├── config.toml       # project_id = "qrmesacardapio" (stack local Docker)
└── functions/        # 6 Edge Functions (admin-users, plans-checkout, plans-subscribe, plans-webhook, plans-verify, pix-charge, payments-webhook, account-delete)
```

---

## 3. Arquitetura de Dados (resumo)

### Tabelas principais (públicas, RLS = `private.is_member(restaurant_id)`)
| Tabela | Propósito |
|--------|-----------|
| `restaurants` | Tenant: nome, slug, logo, tema, plano, configurações |
| `restaurant_members` | Equipe: `user_id`, `role` (dono/gerente/cozinha/caixa) |
| `products` / `categories` | Cardápio (preço, disponibilidade, estoque, janelas de venda, sugestões cruzadas) |
| `restaurant_tables` | Mesas: número, localização, `qr_secret` (migração 20), PIN |
| `orders` / `order_items` | Pedidos do salão (status: received/preparing/ready/paid/cancelled) |
| `bills` / `payment_transactions` | Contas fechadas + recebimentos (status: aberta/quitada/cancelled; métodos: cash/pix/credit_card/debit_card/meal_voucher) |
| `cash_sessions` / `cash_movements` | **Caixa do dia** (migração 23): 1 aberto/loja, fundo de troco, sangria/suprimento, fechamento com conferência |
| `coupons` | Cupons de desconto (% ou fixo, validade, uso único/múltiplo) |
| `subscriptions` / `plan_usage` | Plano ativo, trial, uso de mesas/pedidos |
| `platform_secrets` / `payment_secrets` | Segredos por loja (MP access_token, chaves Pix estático, etc.) — **nunca no front** |

### RPCs `security definer` (chamadas pelo front via `private.rpc`)
| RPC | Quem pode chamar | O que faz |
|-----|------------------|-----------|
| `table_orders(p_table_id, p_qr_key)` | `anon` (com QR secret) | Lista pedidos de uma mesa (anti-fraude) |
| `open_table_session` / `keep_table_session` / `end_table_session` | autenticado | Sessão da mesa (tempo ocioso, expulsão) |
| `create_order` | autenticado | Cria pedido + itens (rate limit 8/mesa/60s) |
| `confirm_order` | cozinha | Muda status received → preparing → ready |
| `settle_bill` | caixa/dono/gerente | Fecha conta, grava pagamentos, marca pedidos paid |
| `open_cash_session` / `register_cash_movement` / `cash_summary` / `close_cash_session` | caixa/dono/gerente | Caixa do dia (migração 23) |
| `find_profile_by_email` | dono/gerente | Busca usuário por e-mail para convidar |

---

## 4. Páginas & Permissões (menu lateral)

| Seção (rota) | Grupo | Quem vê | Descrição |
|--------------|-------|---------|-----------|
| `/app/cardapio` | EXPERIÊNCIA | todos | Meu cardápio (preview do que o cliente vê) |
| `/app/customer` | EXPERIÊNCIA | todos | Cardápio do cliente (simulação) |
| `/app/kitchen` | OPERAÇÃO | dono, gerente, cozinha | KDS (cozinha/bar) |
| `/app/cashier` | OPERAÇÃO | dono, gerente, caixa | Salão em tempo real (mesas, pedidos, status) |
| `/app/fechamento` | OPERAÇÃO | **dono, gerente, caixa** | **Contas abertas** (cobrar, rateio, recibo) + **Caixa do dia** (abrir/fechar, sangria, conferência) — *caixa entra direto na aba Caixa* |
| `/app/financeiro` | GESTÃO | **dono, gerente** | **Faturamento, ticket, produtos, horas, formas, caixa histórico** + reimpressão de recibo + conferência |
| `/app/notificacoes` | OPERAÇÃO | todos | Push/avisos internos |
| `/app/manager` | GESTÃO | dono, gerente | Cardápio, categorias, equipe, QR Codes, segurança, pagamentos, plano |

---

## 5. Funcionalidades Implementadas (checklist)

### Cardápio & Pedidos
- [x] CRUD produtos/categorias (foto, preço, descrição, estoque, janelas de venda)
- [x] Sugestões cruzadas (D15)
- [x] Tema do cardápio público (cores, logo, fonte, frame QR, formato impressão)
- [x] Pedido direto da mesa (QR com segredo) → KDS tempo real
- [x] Confirmação anti-fraude (GPS/IP) configurável por loja
- [x] Rate limit 8 pedidos/mesa/60s no `create_order`

### Caixa & Fechamento (página **Fechamento & pagamentos**)
- [x] Contas abertas por mesa (subtotal, pessoas, tempo, botão Cobrar/Liberar)
- [x] Drawer da conta: itens por pessoa, taxa ligável, desconto R$/%, cupom, gorjeta
- [x] **Rateio completo**: mesa inteira / por pessoa / partes iguais (N) / valor livre
- [x] Pagamentos parciais (saldo restante visível)
- [x] Dinheiro com cálculo de troco; Débito/Crédito/Pix (comprovante); Vale
- [x] **Recibo 58/80 mm** (janela de impressão nativa do navegador)
- [x] **Caixa do dia**: abrir com fundo, sangria/suprimento, totais por forma, esperado na gaveta (só dinheiro), fechar com contado/diferença, último fechamento
- [x] Migração 23 + 4 RPCs `security definer` (abrir, movimento, resumo, fechar)

### Financeiro & Análise (página **Financeiro & análise**)
- [x] KPIs: faturamento (com variação vs período anterior), contas quitadas, ticket médio, em aberto, itens vendidos, canceladas
- [x] Faturamento por dia (gráfico barras, todos os dias do recorte)
- [x] Formas de pagamento (valor + participação % — barras)
- [x] Produtos mais vendidos (quantidade + receita, top 8)
- [x] Horários de pico (pedidos por hora)
- [x] Lista de contas do período com **reimpressão de recibo**
- [x] Sessões de caixa: quem abriu/fechou, fundo, esperado, contado, sobra/falta, diferença acumulada

### Gestão do Restaurante
- [x] Cardápio, categorias, equipe (convite por e-mail, roles), QR Codes (impressão A4/A5, grade, style)
- [x] Segurança: régua anti-fraude (GPS, IP, tempo ocioso, expulsão)
- [x] Pagamentos: config Mercado Pago / Pix estático / manual; taxa de serviço; gorjeta
- [x] Plano: trial 7 dias, checkout assinatura (MP), portal de gestão

### Autenticação & Segurança
- [x] Supabase Auth (email/senha, MFA TOTP opcional)
- [x] Roles + RLS por `restaurant_id` (zero cross-tenant leak)
- [x] Edge Functions com `service_role` só no servidor (segredos em `private.payment_secrets`)
- [x] Webhooks MP com HMAC (`timingSafeEqual`) + idempotência
- [x] Headers de segurança no `vercel.json` (CSP, HSTS, X-Frame, etc.)
- [x] Sentry no front (opcional via `VITE_SENTRY_DSN`)

### Jurídico / LGPD / CDC (parcial)
- [x] Termos de Uso + Política de Privacidade (páginas públicas)
- [x] Checkbox de aceite no cadastro (bloqueia sem aceite)
- [x] **Aceite gravado em `user_metadata`** (`terms_accepted_at`, `terms_version`)
- [ ] **Dados da empresa no rodapé** (CNPJ, razão social, endereço, e-mail) — **FALTA**
- [ ] **Política de reembolso/cancelamento** — **FALTA**
- [x] **Exclusão de conta/dados** — código **pronto**: edge `account-delete` **v2 ligada no front** (botão "EXCLUIR" do Settings) → RPC `close_restaurant_account` (migração 26) → loja vira **túmulo anonimizado** e o **financeiro fica retido 5 anos** (dado pessoal zerado: nome/telefone, observações do pedido, pagador, BR Code e texto do caixa) + purge no `pg_cron`. As FKs `RESTRICT` viraram `DEFERRABLE` na migração 19. ⚠️ **Publicação manual pendente** — ordem na `FASE0.md` §9 (edge **antes** da 26; ensaio em projeto separado na Etapa 1.5)
- [ ] Contraste WCAG 2.2 AA (~16 falhas)
- [ ] Acessibilidade: skip-link, `aria-describedby`, trap de foco em modais, `prefers-reduced-motion`

---

## 6. O que NÃO está pronto / Dívidas Conhecidas

| Área | Item | Status |
|------|------|--------|
| **Cobrança produção** | MP access_token por loja salvo em `payment_secrets`, webhook URLs registradas no painel MP | Funções prontas, **deploy manual pendente** |
| **Migração 23 (caixa)** | `supabase/23_caixa_e_fechamento.sql` + habilitar 4 RPCs em Settings → API → Functions | Front pronto, **aplicar no Supabase pós-deploy do front** |
| **Dados empresa** | CNPJ/razão/endereço/e-mail no rodapé + termos/privacidade | **Crítico CDC/Decreto 7.962** |
| **Política reembolso** | Texto legal + fluxo de estorno assinatura | **Crítico CDC art. 49** |
| **Exclusão LGPD** | Botão "Excluir minha conta" → edge `account-delete` **v2** → RPC `close_restaurant_account` (mig 26): túmulo anonimizado + financeiro retido (sem dado pessoal) + purge no `pg_cron`; FKs `DEFERRABLE` (mig 19) | **Código pronto** (branch `fase0-seguranca-exclusao`) — **deploy manual pendente** (FASE0.md §9) |
| **Acessibilidade WCAG** | Contraste, skip-link, labels, modais, reduced-motion | 16 falhas mapeadas |
| **Imagens** | Verificar licença das fotos em `public/images/*` | Não verificado |
| **Analytics** | Zero rastreadores (GA desligado). Sentry opcional não citado na política | OK hoje, documentar se ligar |
| **Teste ponta-a-ponta MP** | Ciclo sandbox nunca rodou (cartão 5031 4332 1540 6351 CVV 123; planos TEST IDs) | Pendente |

---

## 7. Migrações & Deploy (ordem crítica)

1. **Front primeiro** (`git push` → Vercel deploya)
2. **Aplicar migração 23** no painel Supabase (`supabase/23_caixa_e_fechamento.sql`)
3. **Habilitar 4 RPCs** em Settings → API → Functions: `open_cash_session`, `register_cash_movement`, `close_cash_session`, `cash_summary`
4. Deploy das 6 Edge Functions (`supabase functions deploy <fn> --project-ref sojxypzxtowutyatjbqj`)
5. Registrar **2 webhooks MP** no painel MP: `payments-webhook` + `plans-webhook`
6. Salvar `payment_secrets` por loja (access_token MP, chaves Pix) via dashboard
7. Configurar `platform_secrets` (chaves globais MP)

> **Nunca commitar `.env.example`** — ele tem `VITE_SENTRY_DSN=` vazio.  
> **Nunca colocar segredo MP no env do front** — só `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` (públicas).

---

## 8. Scripts Úteis

```bash
# Desenvolvimento (já roda no preview 8443)
pnpm dev

# Qualidade (rodam no CI)
pnpm format        # oxfmt
pnpm typecheck     # tsc --noEmit
pnpm test          # vitest (196 testes)
pnpm build         # vite build → dist/

# Banco (exige Docker)
pnpm test:db       # sobe stack local, aplica migrações, roda pgTAP (111 asserções)

# Supabase CLI
npx supabase status
npx supabase db push --linked         # aplica migrações na nuvem
npx supabase functions deploy <fn> --project-ref sojxypzxtowutyatjbqj
```

---

## 9. Referências Rápidas (arquivos-chave)

| O que procurar | Arquivo |
|----------------|---------|
| Tipos centrais (Section, Order, Product, PaymentConfig, Role) | `src/data.ts` |
| Roteador + guardas de role + menu lateral | `src/App.tsx` (linhas ~1000–1200, ~2070–2350) |
| Operação: conta + caixa do dia | `src/Closing.tsx` |
| Gestão: financeiro/análise + reimpressão | `src/Finance.tsx` |
| Gestão: cardápio/equipe/QR/segurança/pagamentos | `src/Operations.tsx` |
| Cardápio público (cliente) | `src/Customer.tsx` |
| KDS cozinha | `src/Operations.tsx` (export `Kitchen`) |
| Landing / planos / auth / termos | `src/PublicSite.tsx` |
| Funções de dados (RPC, select, mutations) | `src/lib/realdata.ts` |
| Matemática pura (rateio, desconto, troco, esperado) | `src/lib/closing.ts` |
| Análise pura (faturamento, produtos, horas) | `src/lib/analytics.ts` |
| Recibo (montagem + impressão) | `src/lib/receipt.ts` |
| Auth / membership / MFA | `src/lib/auth.ts` |
| Migrações (01–23) | `supabase/NN_*.sql` |
| pgTAP (RLS + caixa) | `supabase/tests/NN_*.sql` |
| Edge Functions | `supabase/functions/<fn>/index.ts` |
| Checklist publicação + envs Vercel | `PUBLICACAO.md` |
| Auditoria completa 2026-10-29 | `docs/revisoes/2026-10-29-auditoria-producao.md` |
| Specs por feature | `docs/superpowers/specs/` |

---

## 10. Como pedir ajuda a uma IA com este contexto

> **Copie este arquivo inteiro** e envie com um prompt como:

```
Este é o estado atual do meu SaaS "QR Mesa Cardápio" (React 19 + Supabase).
Quero que você:
1. Identifique os 3 maiores riscos para lançamento comercial hoje.
2. Sugira uma priorização de backlog (próximas 4 semanas) balanceando: compliance (LGPD/CDC), dívida técnica, UX caixa/dono, e receita (cobrança funcionando).
3. Aponte arquiteturas/patterns que estou subutilizando (ex.: Realtime, RPCs, pgTAP, Edge Functions).
4. Sugira melhorias de acessibilidade (WCAG 2.2 AA) com baixo esforço.
```

---

## 11. Contato do Projeto

- **Supabase project ref:** `sojxypzxtowutyatjbqj`
- **Supabase URL:** `https://sojxypzxtowutyatjbqj.supabase.co`
- **Organização:** `vdbkkojgqakxbijtcvkw`
- **Branch principal:** `main` (push = deploy Vercel)
- **Node/pnpm:** definidos em `.mise.toml`

---

*Gerado em 2026-12-05 a partir do código-fonte (commit não especificado — use `git log -1 --oneline` para rastrear).*