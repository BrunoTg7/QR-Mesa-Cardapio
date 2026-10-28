# Triagem da rodada 1 contra o código (2026-10-28)

> Método: cada achado da revisão externa
> (`2026-10-28-rodada1-ia-externa.md`) foi conferido **no código real**, com
> `arquivo:linha` como evidência. A revisora trabalhou sem acesso ao código e
> marcou honestamente "não verifiquei" — esta triagem fecha essas lacunas.

## 1. Achados que a revisora supôs e o código JÁ RESOLVE

| Achado da revisão | Veredito | Evidência |
|---|---|---|
| P0 — "Sem menção a validação de `x-signature` do MP" | **Já implementado nos 2 webhooks.** HMAC-SHA256 do manifest, sem header → 401, assinatura inválida → 401, sem segredo → 503 (MP reenvia depois). E **reconsulta o estado autoritativo na API do MP** antes de alterar qualquer coisa — exatamente a receita pedida. | `supabase/functions/plans-webhook/index.ts:111-151` (valida), `:157-182` (GET `/preapproval/{id}` — "o corpo traz só o id"); `payments-webhook/index.ts:94-142` |
| P1 — "`mp_preapproval_id` só basta se for `UNIQUE` + upsert atômico" | **É `UNIQUE` e o upsert é atômico** (update → se não achou, insert; idempotente por evento repetido). Webhooks fora de ordem convergem porque o estado vem sempre do GET atual do MP, não do corpo do evento. | `supabase/15_plano_checkout.sql:51` (`mp_preapproval_id text unique`), `:133-155`; `plans-webhook/index.ts:157-182` |
| P2 — "`search_path` não fixado em `security definer`" | **Fixado em todas as funções** (`set search_path = public, pg_temp` em 01/02/04/11/12/14/15…). | ex.: `14_pagamentos_checkout.sql:286`, `15_plano_checkout.sql:121` |
| P2 — "revisar `GRANT EXECUTE`; revogar `PUBLIC` por padrão" | **Já feito**: `revoke all on all tables in schema public from anon, authenticated` + grants mínimos por papel; `revoke all` das funções `private.*` antes dos grants seletivos. | `01_schema.sql:582-607`, `:294-300`; `14_pagamentos_checkout.sql:90-92` |
| P1 — "PIN sem rate limit (10 mil combinações)" | **Existe lockout por mesa: 10 tentativas erradas → trava a mesa** (`failed_attempts >= 10` → `locked_at`). | `supabase/11_seguranca_comanda.sql:201-209` |
| P1 — "token embutido no QR por mesa" | **Esse é o desenho atual** — migração 16 coloca o segredo por mesa no QR. | `supabase/16_qr_segredo_mesa.sql` |
| P2 — "sem teste de componente do gate" | **Existe** (a revisão pegou o §6.2 do relatório, que só diz que falta a *transição vinda do banco* em componente). | ver §4 do relatório; `src/lib/subscription.test.ts` |
| P2 — "só pós-JS → social previews sem título/imagem" | **Parcialmente errado para a raiz:** o `index.html` do build já nasce com `title`, `description`, `og:title/description/image/url` e canonical injetados no build — o preview de WhatsApp/Instagram **da landing (raiz)** funciona sem JS. O que fica fraco são rotas internas (`/planos`), que compartilham o OG da raiz. | `vite.config.ts` (`transformIndexHtml` — tags og/twitter/canonical), `.figma/make/site.json` |

## 2. Achados CONFIRMADOS (valem plano)

| Prio | Achado | Evidência / detalhe |
|---|---|---|
| **P0** | **Nenhuma suíte de teste de RLS** — o isolamento multi-tenant não é provado por teste automatizado (os 150 testes são Vitest do front). | ~~ausência confirmada~~ → **RESOLVIDO (2026-10-28)**: suíte pgTAP em `supabase/tests/` (9 arquivos, 63 asserções), `pnpm test:db` local + job `db-tests` no CI. |
| **P0** | **Chave Pix editável por GERENTE, sem auditoria.** A policy de update de `restaurant_payment_configs` aceita `dono` **ou** `gerente`; não há log de quem trocou a chave. (SELECT anônimo é de propósito — o PWA do cliente gera o QR, D9/D20.) | `14_pagamentos_checkout.sql:82-86` (update = dono/gerente), `:60-62` (anon select documentado). |
| **P0** | **Checkout transparente nunca rodou contra o sandbox do MP** — depende dos deploys pendentes (migração 17, `plans-checkout`/`plans-subscribe`, `mp_public_key`). Ciclo completo (aprovado/recusado/pendente/reenvio de webhook) antes de cobrar de verdade. | estado operacional; checklist em `PUBLICACAO.md`. |
| **P1** | **Fail-open sem alerta e sem prazo** — o ramo "coluna ausente/desconhecido" abre o painel (por design, testado), mas **não dispara nenhum evento** (a infra de `monitoring.ts` existe e não é chamada nesse ramo) e não há grace/tempo-limite. | `src/lib/subscription.ts:22` (contrato do fail-open); `src/lib/monitoring.ts` (chamado em outro lugar). |
| **P1** | **Sem rate limit por IP/global na criação de pedido** — o lockout cobre a mesa, não um atacante varrendo várias mesas. Limite de pedidos pendentes por mesa: **não verifiquei**. | `11_seguranca_comanda.sql` (só `table_pins.failed_attempts`). |
| **P1** | **`subscription_payments.status` pode regredir** num evento tardio (update de status é incondicional na linha do histórico). Na prática o webhook lê o status atual no GET (converge), então o impacto é pequeno — hardening opcional: nunca rebaixar `authorized` → `pending`. | `15_plano_checkout.sql:134-137`. |
| **P1** | **Texto da UI do Pix** ("QR para pagar" × "pago") e wording do caixa: **não verifiquei** nesta triagem — revisar junto com o item da chave. | — |

## 3. Achados de PRODUTO/NEGÓCIO/OPS (decisão do dono, sem bloqueio técnico)

Os demais estão **aceitos como backlog** (não contestados): abuso de trial
sem cartão (e-mail/telefone verificado, 1 por CNPJ), precificação/limites dos
planos + plano anual, onboarding com importação de cardápio, E2E Playwright
do fluxo pedido→cozinha→caixa, saúde do `pg_cron` + PITR + runbook, Sentry de
produção, pré-render das rotas internas, orçamento de performance do cardápio,
revisão jurídica de `/termos` e `/privacidade`, WhatsApp de suporte.

## 4. Lista de bloqueios REVISADA após verificação

A revisora bloquearia 7 coisas; verificado o código, a fila real é:

1. ~~Validação de assinatura dos webhooks~~ → **JÁ ESTÁ FEITO** (só falta operacional: registrar o webhook e preencher `mp_webhook_secret`).
2. ~~Suíte de teste de RLS~~ → **FEITO** (2026-10-28): 63 asserções pgTAP em `supabase/tests/`, `pnpm test:db` local + job `db-tests` no CI.
3. ~~`mp_preapproval_id UNIQUE`~~ → **JÁ ESTÁ FEITO**; falta o **ciclo no sandbox do MP** (pendência de credencial).
4. **Pix**: restringir edição da chave a `dono` (+ trilho de auditoria) e revisar wording "pago"×"QR para pagar" (P0).
5. **Rate limit por IP/global** no `create_order` (P1).
6. **Alerta + grace no fail-open** do gate (P1).
7. Termos/privacidade, backups e Sentry → pendências de operação/jurídico, não de código.

## 5. Próximo passo

Cada item confirmado da §2 que o dono aprovar vira plano em
`docs/superpowers/plans/` (fluxo superpowers) — começando pelo P0 da RLS.

## 6. Achado e corrigido durante a implementação da suíte

- **PWA (anon) tomava 42501 ao gerar o QR Pix estático**: a policy
  `payment_configs_select` (`14_pagamentos_checkout.sql:66-75`) correlaciona a
  mesa ativa por `restaurant_tables.restaurant_id`, mas a migração `16:58-62`
  estreitou a grant do anon em `restaurant_tables` e deixou `restaurant_id` de
  fora — a subconsulta da policy morria com "permission denied for table
  restaurant_tables". Corrigido pela migração
  `18_grant_restaurante_id_mesa_anon.sql` (a coluna não é segredo: o menu
  público já expõe o restaurant_id via products/categories; `qr_secret`
  continua fora da grant). Revelado pelo teste
  `supabase/tests/07_pagamento_config.sql`.
