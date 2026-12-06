# Fase 0 — Conferir e destravar o lançamento

**Data:** 2026-12-05 · **Modo:** somente leitura · **Nada foi alterado** (nenhuma migração, nenhum deploy, nenhum commit).

Complementa `SISTEMA_ATUAL.md`. Fonte: código e migrações do repositório + documentação atual do Mercado Pago (consultada em 05/12/2026).

**Validação local (06/12/2026):** `pnpm format` ✅ · `pnpm typecheck` ✅ · `pnpm test` ✅ **240 testes / 27 arquivos** · `pnpm build` ✅ (9,7 s) · `pnpm test:db` ✅ **17 arquivos / 172 asserções PASS** (Docker Desktop religado para a rodada).

**Verificação remota (produção) não foi possível:** a conta Supabase do CLI está sem privilégio (403 em `migration list` e `functions list`) e a leitura do `.env` foi recusada. Os passos de verificação estão na §4.6 — **quem roda é você**.

---

## 1. Planos — o que cada um libera HOJE (e onde é validado)

| Recurso | Básico R$ 49,90 | Profissional R$ 89,90 | Validado em |
|---|---|---|---|
| **Mesas ativas** | até **15** | ilimitado | **SÓ INTERFACE** — `src/lib/subscription.ts:111` (`tableLimit`), guard duplicado em `src/lib/realdata.ts:2304` (`syncTables`, roda no navegador) + UI `Cashier.tsx:477`. **Servidor/RLS não valida**: `tables_write` libera por papel (`01_schema.sql:400-414`) → ⚠️ **gap (regra 6 do plano)** |
| **Estado da assinatura** (trial/ativo libera; vencido/suspenso = modo consulta) | liberado | liberado | **SÓ INTERFACE** — `src/lib/subscription.ts:25`, `src/App.tsx:1059` + banner `PlanBlockedBanner`. RLS não olha `restaurants.status` → time de loja inadimplente continua gravando via API ⚠️ |
| Preço cobrado | 49,90 | 89,90 | **SERVIDOR ✅** — fonte única `supabase/functions/_shared/plans.ts:19` (`PLANS`); `restaurants.monthly_price` só muda pela RPC `register_plan_payment` (`15_plano_checkout.sql:163`) |
| Checkout (hospedado + transparente) | ✅ | ✅ | **SERVIDOR ✅** — `plans-checkout/index.ts:68` exige papel `dono` (gerente/caixa → 403) |
| Cardápio, QR, pedidos, KDS | ✅ | ✅ | sem gate de plano (gate é por papel) |
| **Comanda coletiva por pessoa** (`scope='pessoa'`) | **liberado** | ✅ | **nenhum gate de plano** ⚠️ diverge do marketing (landing mostra como exclusivo do Profissional) |
| **Equipe com permissões** (convite) | **liberado** | ✅ | `App.tsx:2359` `canManageTeam = dono && !blocked` — **não olha plano** ⚠️ diverge do marketing |
| **Painéis cozinha / caixa / gestão** | **liberados** | ✅ | gate é `allowedByRole` (`App.tsx:176`), por **papel**, não por plano ⚠️ diverge do marketing |
| Suporte prioritário | ❌ | ✅ | fora do código (contrato) |
| NFC-e, delivery, TV, chamar garçom, pedido pelo garçom | — | — | **não existem** (Fases 1–4) |

### 1.1 Decisão (TOMADA em 06/12/2026): **opção A refinada**
O marketing (landing `/planos`) e o código discordavam em 3 pontos: equipe, painéis e comanda por pessoa. Os caminhos eram:

- **A)** Liberar tudo nos dois planos → mexe só na landing (1 arquivo), zero risco técnico;
- **B)** Criar gate de plano **no servidor** (RPC/RLS) → exige migração nova + testes pgTAP, e regra 6 do plano (validar limite no servidor);
- **C)** Deixar como está (vale só o texto) → risco de reclamação de cliente Básico que "não pode" usar o que já funciona.

**Decisão do dono (06/12/2026) — opção A refinada:**
- **Nos DOIS planos:** TV, chamar garçom, delivery e adicionais;
- **Só no Profissional:** pedido pelo garçom (staff order).

Implicações:
1. **Landing** (`src/PublicSite.tsx`, `src/lib/constants/plans.ts`): refletir a matriz — mudança de front, editada só com o seu "gostei".
2. **Gate "pedido pelo garçom só no Profissional" ainda não existe**: hoje `create_order` aceita **qualquer membro** sem olhar plano (`22:86-93`). Valer a regra exige migração + teste pgTAP (regra 6: validação no servidor) → **item de backlog da Fase 1+**, hoje é só marketing.
3. Equipe e painéis continuam liberados nos dois planos (é o código que manda) → a landing é que muda para bater com ele.

> Independente da escolha: **o limite de 15 mesas precisa subir para o servidor** — **feito na migração 25** (`trg_table_limit`). O `vercel.json` continua pendente (§6.3).

---

## 2. Perfis — o que cada papel libera HOJE

Seções por papel (`src/App.tsx:176` `allowedByRole`):

| Papel | Seções |
|---|---|
| `dono` / `gerente` | cardapio, customer, kitchen, cashier, fechamento, **financeiro**, notificacoes, manager |
| `caixa` | cashier, fechamento, notificacoes |
| `cozinha` | kitchen, notificacoes |

### 2.1 Matriz de permissões (3 camadas)

✅ = liberado · ❌ = negado · ⚠️ = funciona na UI mas **não é travado no servidor**

| Ação | dono | gerente | cozinha | caixa | Interface | Servidor (RPC/edge) | RLS |
|---|---|---|---|---|---|---|---|
| Ver cardápio/preview | ✅ | ✅ | ✅ | ✅ | `allowedByRole` | — | products/categories select = público (`01:418/440`) |
| Editar produtos/categorias/extras | ✅ | ✅ | ❌ | ❌ | Manager | — | escrita = dono/gerente (`01:422-480`) ✅ |
| Editar identidade/tema/QR/publicar | ✅ | ✅ | ❌ | ❌ | Settings (`App.tsx:1793` só dono) + Manager | — | `restaurants_update` = owner/dono/gerente/super (`02:54`) |
| **Equipe** (convite/papel) | ✅ | ❌ | ❌ | ❌ | `canManageTeam` = dono && !bloqueado | `find_profile_by_email` exige papel dono/gerente (`21:53-70`) ✅ · escrita membership = só owner ✅ | `members_*` = owner (`01:378-392`) ✅ |
| **Config de pagamentos** (taxa, gorjeta, chave Pix) | ✅ | ✅ | ❌ | ❌ | `canManagePayments` = dono/gerente (`App.tsx:2375`) | — | escrita = dono/gerente (`14:78-86`) ✅ |
| **Cupom de desconto** | ✅ | ✅ | ❌ | ❌ | Manager | `validate_coupon` = dono/gerente (`14:378`) ✅ | escrita = dono/gerente ✅ |
| **Assinatura / checkout do plano** | ✅ | ❌ | ❌ | ❌ | Settings | edge exige `dono` ✅ | `subscription_payments` select = só owner (`15:66`) ✅ |
| **KDS** (received→preparing→ready) | ✅ | ✅ | ✅ | ❌ | kitchen | — | `orders_update` = **qualquer membro** (`01:511-515`) ⚠️ papel não é checado |
| **Salão / mesas** (abrir mesa, PIN, sessão) | ✅ | ✅ | ❌ | ✅ | cashier | RPCs de sessão validam mesa+PIN ✅ | escrita mesa = dono/gerente/caixa (`01:400-414`) ✅ |
| **Criar pedido do garçom** (staff order) | ✅ | ✅ | ⚠️ | ✅ | cashier (`onStaffOrder`) | `create_order` aceita **qualquer membro** sem PIN (`22:86-93`) ⚠️ não valida papel | — |
| **Criar pedido do cliente (QR)** | anon | — | — | — | Customer | `create_order`: PIN/sessão + **rate limit 8/60s** + preço vem do catálogo + estoque (`22`) ✅ | `orders_insert` = mesa ativa (`01:499`) ✅ |
| **Fechar conta / rateio / desconto** | ✅ | ✅ | ❌ | ✅ | fechamento (`canDiscount` = dono/gerente, `App.tsx:2331`) | `close_bill` (`14:502`): staff=dono/gerente/caixa ✅ · desconto/cupom só dono/gerente ✅ · **cozinha → `forbidden`** ✅ · anônimo (cliente QR) só abre conta `pending` sem desconto ✅ | `bills_insert` = staff (`01:553-556`), `bills_update` = dono/gerente (`01:558`) ✅ |
| **Registrar pagamento / baixa** | ✅ | ✅ | ❌ | ✅ | fechamento/cashier | `register_payment` = staff (`14:863`) ✅ · `settle_bill` = staff (`14:440`) ✅ | escrita via RPC |
| **Cancelar conta em aberto** | ✅ | ✅ | ⚠️ **SIM** | ✅ | só o caixa vê o botão | **`cancel_open_bill` (`14:952-979`) NÃO checa papel** — grant é `authenticated` p/ qualquer membro → cozinha pode chamar ⚠️ **GAP** | — |
| **Caixa do dia** (abrir/movimento/fechar) | ✅ | ✅ | ❌ | ✅ | fechamento → aba Caixa | 4 RPCs da `23` exigem dono/gerente/caixa ✅ | select = membro; **escrita só via RPC** (sem policy de insert) ✅ |
| **Financeiro & análise** | ✅ | ✅ | ❌ | ❌ | financeiro | — | select de bills/orders = membro ✅ |
| **QR Codes / impressão / segurança** | ✅ | ✅ | ❌ | ❌ | Manager | — | — |
| **Excluir conta** | ✅ (própria) | ✅ | ✅ | ✅ | Settings "EXCLUIR" | edge `account-delete`: JWT do próprio + `{"confirm":"EXCLUIR"}` + **409 se há outros membros** + cancela MP + purga storage ✅ | — |
| **Super admin** (`/admin/login`) | — | — | — | — | AdminPanel | edge `admin-users` exige `app_metadata.role=super_admin` ✅ | `is_super_admin()` |

### 2.2 Gaps de permissão encontrados (servidor)
1. **`cancel_open_bill` sem gate de papel** — qualquer membro autenticado (inclusive cozinha) cancela conta aberta sabendo o `table_id` da mesa. *Correção: checar `is_member(…, ['dono','gerente','caixa'])` dentro da RPC (migração nova).*
2. **Limite de 15 mesas só no front** (ver §1).
3. **`restaurants.status` / `plan` / `monthly_price` / `trial_ends_at` são editáveis por dono/gerente pela API** — a policy `restaurants_update` (`02:54`) não restringe coluna e **não existe trigger** protegendo essas colunas (só `handle_new_user` e `set_updated_at`). Dá para um dono autosserviço `update restaurants set status='ativo', plan='profissional'` com o próprio JWT. *Correção: trigger `before update` que só deixa super-admin/edge mudar essas colunas.*
4. **Modo consulta é só de UI** — loja vencida continua gravando via API (mesma causa do item anterior, outra face).
5. **`orders.status` sem transição validada** — qualquer membro atualiza para qualquer valor (ex.: cozinha marcar `paid`). Baixo risco (o financeiro passa por RPC), mas é regra de negócio no cliente.
6. **`table_pins` e `product_suggestions` têm escrita para qualquer membro** (`11:143`, `08:47` — `is_member` sem papéis) → cozinha regenera PIN da mesa.
7. **`create_order` sem gate de papel para equipe** — pode ser intencional (qualquer funcionário lança pedido); confirmar.

---

## 3. FKs — inventário, estado e proposta de exclusão (✅ **APROVADO pelo dono em 2026-12-05** — virou migrações 19/25/26, ver §7/§8)

### 3.1 As 5 FK `RESTRICT` do projeto — e quem já as corrigiu

| # | FK | Arquivo | Dados que travavam | Estado |
|---|---|---|---|---|
| 1 | `products.category_id → categories` | `01_schema.sql:77` | apagar categoria com produtos | **`supabase/19_exclusao_conta.sql`** troca para `NO ACTION DEFERRABLE INITIALLY DEFERRED` (checagem migra p/ COMMIT: cascade completo passa; deleção isolada continua recusada) |
| 2 | `orders.table_id → restaurant_tables` | `01_schema.sql:107` | apagar mesa com pedidos | idem (19) |
| 3 | `bills.table_id → restaurant_tables` | `01_schema.sql:143` | apagar mesa com contas | idem (19) |
| 4 | `bill_orders.order_id → orders` | `14:174` | apagar pedido já faturado | idem (19) |
| 5 | `payment_transactions.table_id → restaurant_tables` | `14:202` | apagar mesa com pagamentos | idem (19) |

> ⚠️ **A migração 19 existe só no seu computador** (`git status` → `?? supabase/19_exclusao_conta.sql`). **Não está no git e não sei se foi aplicada na produção.** Sem ela, a exclusão de conta falha com `23503` no meio do cascade. (O mesmo vale para 20, 21, 22, 23, para `functions/account-delete` e para os testes 09–13 — todos **untracked**.)

Demais FKs relevantes (nenhuma bloqueia exclusão de usuário/loja):
`restaurant_members.user_id → auth.users CASCADE` · `profiles.id → auth.users CASCADE` · `restaurants.owner_id → auth.users SET NULL` · `bills.closed_by / payment_transactions.created_by / cash_sessions.opened_by|closed_by / cash_movements.created_by → auth.users SET NULL` · tudo que é filho de `restaurants` ou `bills` → `CASCADE` · `order_items.product_id`, `order_item_extras.extra_id`, `bills.coupon_id` → `SET NULL`.

### 3.2 Proposta por tabela: apagar / anonimizar / reter

**Princípio:** apagamos **dado pessoal e operacional**; retenemos **histórico financeiro anonimizado por 5 anos** (obrigação legal/defesa — LGPD art. 16 II permite manter tratamento para cumprimento de obrigação legal; a revisão jurídica confirma o prazo). Nada de dado pessoal de cliente sobrevive.

| Tabela | Proposta | Como |
|---|---|---|
| `profiles` (dono) | **apagar** | já `CASCADE` com o `auth.users` |
| `restaurant_members` | **apagar** | `CASCADE` |
| `storage.assets/{restaurantId}` | **apagar** | já faz a edge `account-delete` |
| `auth.users` | **apagar** | já faz (admin API) |
| `restaurants` (identidade) | **anonimizar + manter (túmulo)** | nova coluna `deleted_at`; nome→"Restaurante excluído", slug→`excluido-<8>`, cidade/endereço/telefone/hora­rios/logo/banner→NULL, `published=false`; RLS passa a **esconder o túmulo de todo mundo** (inclusive dono), acesso só `service_role`/super admin |
| `categories`, `products`, `product_extras`, `product_suggestions` | **apagar** | `CASCADE` a partir do túmulo |
| `restaurant_tables`, `table_pins` | **apagar** | `CASCADE` |
| `restaurant_payment_configs` | **apagar** | `CASCADE` — contém chaves/chaves de Pix |
| `payment_secrets` (token MP da loja) | **apagar** | `CASCADE` — segredo |
| `coupons` | **apagar** | marketing; `bill_orders.coupon_id` já `SET NULL` |
| `nps_ratings` | **apagar** | sem valor fiscal; traz preferência/comentário |
| **`orders`, `order_items`, `order_item_extras`** | **reter anonimizado** | ficam ligados ao túmulo; `customer_name`→`'Cliente'`, `customer_phone`→NULL (migração 25 + rotina na edge) |
| **`bills`, `bill_orders`** | **reter anonimizado** | `customer_name`→NULL |
| **`payment_transactions`** | **reter anonimizado** | mantém `external_id` (id no MP) e valores = prova da transação |
| **`subscription_payments`** | **reter** | prova de cobrança da **nossa própria** assinatura |
| **`cash_sessions`, `cash_movements`** | **reter** | conferência de caixa; `opened_by/closed_by/created_by` já viram `SET NULL` |
| MP (`preapproval`) | **cancelar** | já faz *best effort* — ver §3.4 |

### 3.3 Por que "túmulo" e não "apagar a loja"
Hoje `account-delete` apaga a linha de `restaurants` e o `CASCADE` leva **orders/bills/payment_transactions junto** — ou seja, hoje o sistema **apaga histórico financeiro**. Para reter, a loja precisa continuar existindo (as FKs apontam para ela). Alternativa (mover linhas para uma loja-lixo) é mais frágil e quebra `external_id`/consulta. **Túmulo anonimizado + RLS fechada** é o desenho que eu recomendo.

### 3.4 Fluxo proposto do `account-delete` (v2)
1. Valida JWT do próprio usuário + `{"confirm":"EXCLUIR"}` (já faz).
2. **NOVO: recusar com `409 subscription_active`** se `restaurants.status='ativo'` e o cancelamento no MP não confirmar — hoje ele cancela *best effort* e apaga mesmo assim, deixando cobrança correndo sem titular.
3. Manter `409` se há **outros membros** (não apagamos dado de terceiros) — mensagem orientando a remover a equipe antes.
4. Para cada loja do dono: anonimizar identidade (túmulo) → apagar operacional/segredos → **reter financeiro anonimizado** → apagar storage → apagar `auth.users`.
5. Job de limpeza (pg_cron) daqui a 5 anos apaga o financeiro retido.

### 3.5 Caso "dono com equipe e assinatura ativa" — resumo
| Situação | Comportamento hoje | Comportamento proposto |
|---|---|---|
| Tem outros membros | `409` e nada é apagado ✅ | mantido |
| Assinatura ativa | cancela *best effort* e apaga **mesmo se falhar** ⚠️ | `409` até confirmar cancelamento |
| Dono é único membro, sem assinatura | apaga tudo (inclui histórico financeiro) ⚠️ | anonimiza + retém financeiro |
| Time inadimplente querendo sumir | — | idem (o estado não muda a LGPD) |

**Aprovado pelo dono (2026-12-05) → implementado na migração 26 + edge `account-delete` v2 (detalhes na §8).**

---

## 4. Mercado Pago — o que o código espera + roteiro de teste (só credenciais de teste)

### 4.1 Onde o código lê credencial (tudo no servidor, nada no front)

| Tabela | Coluna | Quem usa |
|---|---|---|
| `private.platform_secrets` (**linha única, global**) | `mp_access_token` | `plans-checkout`, `plans-subscribe`, `plans-webhook`, `plans-verify`, `account-delete` |
| | `mp_webhook_secret` (Assinatura secreta do painel) | valida `x-signature` do `plans-webhook` |
| | `mp_public_key` (migração `17`) | SDK do checkout transparente (modal da landing) |
| `private.payment_secrets` (**1 por loja**) | `mp_access_token` | `pix-charge` (gera o BR Code) + `payments-webhook` (GET do pagamento) |
| | `mp_webhook_secret` | valida `x-signature` do `payments-webhook` |
| | `itau_*`, `inter_*` | Pix por banco (opcional) |

Colunas criadas por `15_plano_checkout.sql` (sempre aplicada ✅) e `17_chave_publica_mp.sql` (⚠️ verificar se aplicada — ver §4.6).

### 4.2 O teste NÃO afeta dados reais? — **sim, com 3 ressalvas**

1. **Dinheiro:** credenciais **TESTE** (seletor "Teste" no painel) → todas as chamadas vão para o *sandbox*; nenhum cartão real é cobrado, nenhum real é transferido.
2. **Webhooks:** o painel tem URL **Modo teste** e **Modo produção** separadas. Registrando só a de teste, eventos de produção **nunca** chegam (e vice-versa).
3. **Ressalvas (mesmo banco de produção):**
   - `platform_secrets` é **1 linha global**: enquanto estiver com token TESTE, **o checkout de todas as lojas é sandbox**. Sem clientes reais hoje = aceitável, mas é **obrigatório trocar para produção antes do lançamento** (e conferir a assinatura secreta de novo).
   - O teste **grava linhas reais** (`subscription_payments`, `restaurants.status`, `bills`/`payment_transactions`) → use uma **loja dedicada de teste**.
   - Nunca deixe token TESTE em `payment_secrets` de loja com cliente real: o Pix gerado não seria pagável por ninguém de verdade.

### 4.3 Passo a passo (documentação atual do MP, 05/12/2026) — **token não vem para o chat**

1. **Credenciais de teste**
   1. `mercadopago.com.br/developers` → **Suas integrações** → escolher a aplicação.
   2. Seletor de ambiente no topo → **Teste**.
   3. Menu **Credenciais** (ou bloco "Credenciais" no Início) → copiar **Public Key** e **Access Token** de teste.
   4. Cadastre **você** no SQL Editor do Supabase:
      ```sql
      update private.platform_secrets
         set mp_access_token = '<ACCESS_TOKEN_TESTE>',
             mp_public_key   = '<PUBLIC_KEY_TESTE>'
       where id = true;
      ```
2. **Webhook da assinatura (planos)**
   1. Mesma aplicação → menu **Webhooks → Configurar notificações** → aba **Modo teste**.
   2. URL: `https://sojxypzxtowutyatjbqj.supabase.co/functions/v1/plans-webhook`
   3. Eventos: **Planos e assinaturas → "Vinculação de uma assinatura" (`subscription_preapproval`)** e **Pagamentos (`payment`)**.
      ⚠️ **NÃO** ative "Plano de assinatura" (`subscription_preapproval_plan`) nem "Fatura recorrente" (`subscription_authorized_payment`): `plans-webhook` (`index.ts:160`) trata tudo que não for `payment` como preapproval e faria `GET /preapproval/<id-do-plano>` → 404 → **502 em loop de reenvio**.
   4. **Salvar** gera a **Assinatura secreta** → você cola:
      ```sql
      update private.platform_secrets set mp_webhook_secret = '<ASSINATURA_SECRETA>' where id = true;
      ```
   5. Botão **Simular notificação** → precisa responder 200.
3. **Webhook do pagamento da conta (loja)**
   1. Aba **Modo teste**, evento **Pagamentos**, URL `.../functions/v1/payments-webhook`.
   2. Para a **loja de teste**:
      ```sql
      insert into private.payment_secrets (restaurant_id, mp_access_token, mp_webhook_secret)
      values ('<uuid-loja-teste>', '<ACCESS_TOKEN_TESTE>', '<ASSINATURA_SECRETA>')
      on conflict (restaurant_id) do update
        set mp_access_token = excluded.mp_access_token,
            mp_webhook_secret = excluded.mp_webhook_secret;
      ```
   3. Obs.: `pix-charge` já manda `notification_url` em cada cobrança (`pix-charge/index.ts:102`), então a notificação chega mesmo sem cadastro no painel — **mas o segredo é obrigatório** (sem ele → `401 Assinatura inválida`).
4. **Deploy das funções (só depois da sua aprovação)**
   ```bash
   supabase functions deploy plans-checkout            # verify-jwt LIGADO
   supabase functions deploy plans-subscribe           # verify-jwt LIGADO
   supabase functions deploy plans-verify              # verify-jwt LIGADO
   supabase functions deploy account-delete            # verify-jwt LIGADO
   supabase functions deploy admin-users               # verify-jwt LIGADO
   supabase functions deploy plans-webhook   --no-verify-jwt
   supabase functions deploy pix-charge      --no-verify-jwt
   supabase functions deploy payments-webhook --no-verify-jwt
   ```

### 4.4 Cenários do ciclo (cartões vigentes da doc MP — o antigo `5031 4332 1540 6351` **saiu da documentação**)

| Dado | Valor |
|---|---|
| Mastercard crédito | `5480 8328 0103 3311` · CVV `123` · validade `11/30` |
| Visa crédito | `4235 6477 2802 5682` · CVV `123` · `11/30` |
| Amex | `3753 65153556885` · CVV `1234` · `11/30` |
| Elo débito | `5067 7667 8388 8311` · CVV `123` · `11/30` |
| **Titular decide o resultado** | `APRO` = aprovado (CPF `12345678909`) · `OTHE` = recusado · `CONT` = pendente · `FUND` = saldo insuficiente · `SECU` = CVV inválido |
| E-mail do comprador (web) | `test@testuser.com` |

Checklist mínimo do ciclo:
- [ ] **(a) Assinatura aprovada** (`APRO`) → `restaurants.status='ativo'` + linha em `subscription_payments` (via webhook **e** via botão "Verificar pagamento").
- [ ] **(b) Webhook repetido** → segundo POST idempotente (`200 no-op`, `plans-webhook` / `payments-webhook`).
- [ ] **(c) Recusa** (`OTHE`) → banner de erro em pt-BR, status não vira `ativo`.
- [ ] **(d) Pendente** (`CONT`) → "Pagamento em processamento" e depois reconcilia.
- [ ] **(e) Pagamento de conta por Pix (sandbox)** → `payment_transactions.approved`, conta `quitada`, KDS/caixa atualizam.
- [ ] **(f) Inadimplência** → cancelar `preapproval` no painel do MP → `restaurants.status='inadimplente'` + banner.
- [ ] **(g) Webhook caindo** (desligar/errar) → "Verificar pagamento" (`plans-verify`) religa sozinho.

### 4.5 Verificação de deploy — **roda você e cola só a saída**
No **SQL Editor do Supabase** (somente `SELECT`, nada muda):
```sql
-- 1) migração 23 presente?
select to_regclass('public.cash_sessions')   as m23_tabelas,
       to_regclass('public.cash_movements')  as m23_movimentos;

-- 2) funções privadas publicadas (inclui 19–23 e a 24)
select p.proname
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'private'
   and p.proname in ('table_orders','table_bill','find_profile_by_email',
                     'create_order','settle_bill','close_bill','register_payment',
                     'open_cash_session','register_cash_movement','close_cash_session','cash_summary')
 order by 1;

-- 3) segredos da plataforma preenchidos? (sem expor o valor)
select mp_access_token  is not null as tem_token,
       mp_public_key    is not null as tem_public_key,
       mp_webhook_secret is not null as tem_segredo_webhook,
       updated_at
  from private.platform_secrets;

-- 4) FKs ainda estão RESTRICT? (esperado: 0 linhas depois da migra 19)
select c.conrelid::regclass::text as tabela, a.attname as coluna
  from pg_constraint c
  join unnest(c.conkey) with ordinality as k(attnum, ord) on true
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
 where c.contype = 'f'
   and pg_get_constraintdef(c.oid) ilike '%RESTRICT%';

-- 5) subscription_payments tem coluna de e-mail? No repositório NÃO existe
--    (o holderEmail só vai para a API do MP, não persiste). Se aparecer
--    alguma linha aqui, é drift de schema na produção → colar a saída.
select column_name
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'subscription_payments'
 order by ordinal_position;
```
E as **Edge Functions** em **Dashboard → Edge Functions** (esperado: `admin-users`, `account-delete`, `payments-webhook`, `pix-charge`, `plans-checkout`, `plans-subscribe`, `plans-verify`, `plans-webhook`) — ou `npx supabase functions list` **com a sua conta** (a minha deu 403).

---

## 5. Pendências declaradas (não bloqueiam desenvolvimento, **bloqueiam lançamento**)

| # | Item | Quem resolve | Estado |
|---|---|---|---|
| 1 | **Dados da empresa** no rodapé + termos (CNPJ, razão social, endereço, e-mail) | você (CDC / Decreto 7.962) | aguardando dados |
| 2 | **Política de reembolso/cancelamento** (art. 49 CDC) | você + revisão jurídica | aguardando texto |
| 3 | **Banner "demonstração"** até a cobrança estar de verdade | você decide | aguardando |
| 4 | **Ciclo sandbox MP** (§4.4) | juntos: você cadastra secrets/webhooks, eu rodo e relato | roteiro pronto, não executou |
| 5 | **Deploy remoto**: migrações 19–23 (+17?), funções edge, RPCs habilitadas | você (dashboard/CLI com sua conta) | não verificado (§4.5) |
| 6 | **`pnpm test:db`** (pgTAP) | eu, com Docker aberto | ✅ **17 arquivos / 172 asserções PASS** (06/12/2026) |
| 7 | Revisão de licença das imagens (`public/images/*`) | você | não verificado |
| 8 | Contraste/acessibilidade WCAG (~16 falhas) | eu (fase própria) | backlog |

---

## 6. Achados extras do repositório (para você decidir)

1. **Numeração de migração:** `24_seo_vitrine.sql` **já existe e está commitada** → as próximas migrações começam em **`25_`** (o plano falava em `24_`).
2. **Migrações 19–23 + `functions/account-delete` + testes 09–13 estão UNTRACKED** (só nesta máquina). Fora do git = fora de qualquer backup. *Sugestão: commitar em branch, sem push (push = deploy).*
3. **Dois apps no mesmo repositório:** Vite (`src/`, `pnpm build`) **e** Next 16 (`app/`, `pnpm build:next`, commits recentes de SEO). O `vercel.json` atual faz `rewrites: "/(.*)" → /index.html` (**SPA Vite**), o que **engoliria as rotas do Next** se os dois forem publicados no mesmo projeto. Precisa de decisão: qual app é o `vercel.json` do deploy?
4. **`.env.example` está sujo** (`VITE_SENTRY_DSN=`) e **modificado** no working tree — não commitar (regra sua).
5. **Working tree enorme** (35 arquivos modificados + 20 untracked) — o financeiro/fechamento, o SEO e a exclusão de conta estão misturados no mesmo checkout. Vale separar em branches por feature antes do próximo push.

---

## 7. Status dos itens da Fase 0

| Item do plano | Estado |
|---|---|
| `create_order` é anônimo? Como funciona? | ✅ **documentado** — `private.create_order` é `security definer` com `grant … to anon, authenticated` (`22:26-38`, `11:495`): o QR chama sem login, valida mesa ativa + PIN/sessão + **rate limit 8/60 s** + preço/nome vêm **do catálogo** (nunca do payload) + estoque. Membro logado entra sem PIN. |
| Migração 23 e Edge Functions publicadas? | ⚠️ **não consegui verificar** (CLI 403, `.env` recusado) → passos na §4.5 |
| Planos × painéis: o que o código libera hoje | ✅ **tabela na §1 + §2** → **decidido em 06/12/2026** (§1.1: opção A refinada) |
| Teste no sandbox MP | ⏳ **roteiro pronto (§4.3–4.4)** — depende do deploy e dos secrets |
| Rodapé e termos com dados do fornecedor | ⏳ pendência declarada (§5.1) |
| Política de cancelamento/reembolso | ⏳ pendência declarada (§5.2) |
| Segurança do servidor (gaps da §2.2) | ✅ **migração 25** — trigger das 4 colunas de assinatura, gate de papel em `cancel_open_bill`, limite de 15 mesas no servidor + teste pgTAP `15_` (19 asserções) |
| Exclusão de conta (FKs, Storage, edge) | ✅ **migração 26 + edge v2** (desenho aprovado) — túmulo, retenção configurável (default 1825 d), RPC `close_restaurant_account` com 409 `has_team`/`subscription_active`, purge no pg_cron + **varredura de dado pessoal de 06/12/2026** (obs. do pedido, pagador, BR Code, caixa) + teste pgTAP `16_` (**34 asserções**) |
| Suíte pgTAP (`pnpm test:db`) | ✅ **17 arquivos / 172 asserções PASS** — inclui correção pré-existente da `14_seo.sql` (FK de `owner_id`, `now()` congelado, `has_column` qualificado, `has_any_column_privilege` sem overload) |

**Branch `fase0-seguranca-exclusao` (sem push):** `3a8d016` (migrações 19–23, edge `account-delete`, testes 09–13) · `3aa0a76` (migrações 25–26, edge v2, testes 14–16) · **rodada de 06/12/2026** (varredura de PII na 26/16 + este relatório + `SISTEMA_ATUAL.md`).

**Aguardando você:** (a) decisões da §1.1 (**feitas** — opção A refinada) e do `vercel.json`; (b) os SELECTs da §4.5 em produção; (c) confirmar o escopo da **Fase 1** (o plano em fases não está documentado no repo) para eu abrir a branch nova.

---

## 8. Migração 26 — o que apaga, anonimiza e retém (resposta ao dono, 2026-12-06)

### 8.1 Tabela completa

| Destino | O que | Onde na 26 / edge |
|---|---|---|
| **APAGA na hora** (RPC `close_restaurant_account`, bloco 3.3) | `table_pins` (PINs das mesas) · `nps_ratings` · `coupons` · **`private.payment_secrets`** (tokens MP da loja) · `restaurant_payment_configs` (taxas/gorjeta/chave Pix) · `product_suggestions` · `product_extras` · `products` · `categories` | `26:173-184` |
| **APAGA fora da RPC** (edge `account-delete` v2) | `storage.assets/{restaurantId}` (logo/banner/fotos) · **`auth.users`** (cascade apaga `restaurant_members` e o `profiles` já anonimizado) · cancela `preapproval` no MP (best effort) | `account-delete/index.ts` |
| **ANONIMIZA — loja vira TÚMULO** | `restaurants`: nome→"Restaurante excluído", slug→`excluido-<12>`, cidade→null, endereço/telefone/descrição/horários→'', logo/banner→'', tema→null, QR→null, `security_settings`→defaults, `published=false`, `status='excluido'`, `deleted_at=now()` | `26:152-171` |
| **ANONIMIZA** | `profiles` do dono: nome→"Conta excluída", `email`→null (o resto some com o `auth.users` depois) | `26:146-149` |
| **ANONIMIZA** | `orders`: `customer_name`→'Cliente', `customer_phone`→null | `26:207-210` |
| **ANONIMIZA** | `order_items`: `note` (texto livre do cliente)→`''` | `26:213-215` |
| **ANONIMIZA** | `bills`: `customer_name`→null | `26:218-220` |
| **ANONIMIZA** | `payment_transactions`: `customer_name` (pagador, `scope='pessoa'`)→null · `qr_payload`/`qr_image`→null (o BR Code embute o merchant name do titular; a prova é `external_id` + valores) | `26:225-230` |
| **ANONIMIZA** | `cash_sessions`: `notes`→null | `26:232-234` |
| **ANONIMIZA** | `cash_movements`: `reason` (sangria/suprimento)→`''` | `26:236-238` |
| **MATA A MESA (mas mantém a linha)** | `restaurant_tables`: `active=false`, `qr_secret` girado (QR impresso morre), sessão zerada | `26:192-200` |
| **RETÉM — estrutura** | a própria linha do túmulo em `restaurants` + `restaurant_tables` (as FKs dos financeiros apontam para elas) | — |
| **RETÉM — histórico financeiro** | `orders` · `order_items` · `order_item_extras` · `bills` · `bill_orders` · `payment_transactions` (`external_id` do MP + valores = prova da transação) · `subscription_payments` · `cash_sessions` · `cash_movements` — **tudo anonimizado acima** (inclui a varredura de texto livre/pagador/BR Code/caixa pedida em 06/12/2026); `created_by`/`closed_by` viram `null` sozinhos (FK `SET NULL` quando o `auth.users` sai) | implícito (túmulo sobrevive) |
| **RETÉM** | `subscription_payments` (prova de cobrança da nossa assinatura). **No schema do repositório não existe coluna de e-mail** — o `holderEmail` do checkout vai só no payload da API do MP (`plans-subscribe`), não persiste. Se o item 5 da §4.5 achar uma coluna de e-mail em produção, é drift de schema → colar a saída | `15:45-55` |
| **RETÉM invisível** | RLS: dono/equipe não veem o túmulo; só super admin enxerga (suporte/auditoria) | `26:305-327` |
| **APAGA DE VERDADE, depois do prazo** | job diário `lgpd-purga-contas` (04:41) → `delete from restaurants where deleted_at vencido` → **cascade leva o financeiro retido junto**. Prazo lido de `private.retention_policy` (default **1825 dias = 5 anos**, faixa 30–3650, ajustável no SQL Editor; aguarda validação jurídica) | `26:254-294` |

> **Divergência com a §3.2:** o desenho original dizia "apagar `restaurant_tables` em cascata"; a 26 **retém as mesas como estrutura** (desativadas), porque `orders`/`bills`/`payment_transactions` retidos não podem perder a FK. O teste 16 cobre esse comportamento.

### 8.2 Lugares do código que dependiam do DELETE direto em `restaurants`

| # | Lunge | O que fazia | Estado hoje |
|---|---|---|---|
| 1 | `supabase/01_schema.sql:349-351` — policy `restaurants_delete` | dono apagava a própria loja pela API | **removida pela 26** (`26:313`) |
| 2 | `supabase/01_schema.sql:596` — `grant … delete on public.restaurants to authenticated` | grant que alimentava a policy | **permanece inócuo** (sem policy, 0 linhas); opcional revogar depois |
| 3 | `supabase/functions/account-delete` **v1** (commit `3a8d016:178`) | `.from("restaurants").delete()` com `service_role` (bypass RLS) → cascade levava o financeiro | **substituído pela RPC** na v2 (`3aa0a76`) |
| 4 | `supabase/19_exclusao_conta.sql` | FKs `DEFERRABLE` para o cascade completo passar | **mantido** — continua sendo a base do purge e do teste 09 |
| 5 | `private.purge_expired_accounts` (`26:243`) | **único `delete from restaurants` que sobra em produção** | definer (`postgres`), só linhas com `deleted_at` vencido |
| 6 | `src/lib/realdata.ts:1458-1460` | comentário "apagado real … cascade da migração 19" | **atualizado em 06/12/2026** — agora descreve edge → RPC `close_restaurant_account` + túmulo |
| 7 | `src/Settings.tsx` + `deleteAccount()` | só invoca a edge; **nenhum delete direto no front** | já compatível com a v2 (409 vem como texto pt-BR) |
| 8 | `supabase/tests/01_restaurants.sql:90-100` | asserção "donoA não deleta o restaurante B" | **continua passando** (0 linhas), mas o comentário `01:349-351` está obsoleto: agora *ninguém* deleta direto |
| 9 | `supabase/tests/09_exclusao_conta.sql:73` | cascade completo por delete direto | **passa** — roda como superusuário (fora da RLS) e valida a 19, que o purge ainda usa |
| 10 | `supabase/tests/16:368-377` | novo: DELETE direto do dono afeta 0 linhas | cobre a mudança |
| 11 | `SISTEMA_ATUAL.md:162` e `:176` | "schema tem ON DELETE RESTRICT que impede cascade" + "account-delete não ligada no front" | **atualizado em 06/12/2026** (doc) |
| 12 | `FASE0.md` §3.2/§3.3 | "hoje apaga a linha de restaurants" | histórico; §3.2 também diverge no item das mesas (ver §8.1) |
| 13 | Painel admin (`Operations.tsx` / edge `admin-users`) | só `update` de status — **nunca teve delete** | sem impacto |

---

## 9. Passo a passo de publicação (ordem · backup · reversão)

> Regras do dono aplicadas: deploys **manuais e na sua conta**, **nada de push sem "gostei"**, `.env.example` nunca commita, segredos só no servidor. Nesta fase **só o banco e a edge** são publicados; o front fica **travado** até as decisões da §1.1 e do `vercel.json`.

### Etapa 0 — Estado atual (só leitura, roda você)
1. SQL Editor → `supabase/diagnostico_producao.sql` **+** os `SELECT` da §4.5 (itens 1–5) → colar a saída aqui.
2. Dashboard → Edge Functions: confirmar quais das 8 existem (`admin-users`, `account-delete`, `payments-webhook`, `pix-charge`, `plans-checkout`, `plans-subscribe`, `plans-verify`, `plans-webhook`).
3. A saída define a **lista de migrações faltantes** (suspeitas históricas: `01-storage`, `04`, `10`, `13`, `17`) — sem isso, não se publica no escuro.
4. **Extensão `pg_cron`** — a 26 agenda o job diário `lgpd-purga-contas`; sem a extensão a purga **não roda sozinha** (a 26 só avisa com `notice` e segue). No SQL Editor:
   ```sql
   select name, installed_version, default_version
     from pg_available_extensions where name = 'pg_cron';
   select extname from pg_extension where extname = 'pg_cron';
   ```
   - 2ª consulta com linha = já habilitada → nada a fazer (o job é conferido na Etapa 5).
   - Sem linha → Dashboard → Database → **Extensions** → habilitar **`pg_cron` antes da migração 26**.

### Etapa 1 — Backup
1. **Código:** branch `fase0-seguranca-exclusao` já commitada (`3a8d016`, `3aa0a76`) — é o backup do SQL/edge; **sem push**.
2. **Banco:** Dashboard → Database → Backups → **backup manual agora** (ou `pg_dump` com as suas credenciais — token nunca passa pelo chat). Anotar data/hora.
3. **Segredos:** antes de qualquer troca de token MP, copiar os valores atuais de `private.platform_secrets` (§4.3) para o seu cofre — é o "backup" da reversão deles.

### Etapa 1.5 — Ensaio em projeto Supabase separado (**obrigatório antes da Etapa 2**)
Regra do dono: nada da produção é aplicado antes de o mesmo caminho ter passado num projeto descartável.

1. **Criar projeto novo** no dashboard Supabase (plano gratuito, nome `qrmesa-ensaio`, qualquer região).
2. **Aplicar as mesmas migrações da Etapa 2, na mesma ordem**, neste projeto de ensaio (SQL Editor) — incluindo o pré-requisito do `pg_cron` (Etapa 0.4).
3. **Deploy da edge `account-delete` v2** no projeto de ensaio (`supabase functions deploy account-delete --project-ref <ref-do-ensaio>`), com `SERVICE_ROLE`/`SUPABASE_URL` do **próprio** projeto de ensaio.
4. **Popular o cenário completo** (SQL Editor, superusuário): usuário dono + loja `teste` (trial, sem equipe, sem assinatura ativa), categoria/produto/mesa/PIN, pedido com `customer_name`, `order_items.note` com texto, conta, pagamento Pix com `external_id` + `qr_payload`, caixa aberto com `notes` e um sangria com `reason`.
5. **Excluir a conta pelo fluxo real**: logar no app do ensaio → Settings → **EXCLUIR** → esperar `200`.
6. **Conferir o resultado** no SQL Editor do projeto de ensaio:
   ```sql
   select name, slug, status, published, deleted_at from public.restaurants;  -- túmulo
   select customer_name, customer_phone from public.orders;                    -- 'Cliente'/null
   select note from public.order_items;                                        -- ''
   select customer_name, qr_payload, qr_image from public.payment_transactions; -- null/null/null
   select notes  from public.cash_sessions;                                    -- null
   select reason from public.cash_movements;                                   -- ''
   select name, email from public.profiles;                                    -- 'Conta excluída'/null
   select jobname, schedule from cron.job where jobname = 'lgpd-purga-contas'; -- job agendado
   ```
   Nada de dado pessoal pode sobreviver; o job precisa existir.
7. **Purga:** `update public.restaurants set deleted_at = now() - interval '4 years' where status = 'excluido';` → `select private.purge_expired_accounts();` → loja + todo o financeiro retido devem sumir (cascade), **sem erro `23503`**.
8. **Desfazer:** apagar o projeto de ensaio no dashboard. Só depois disso, repetir a Etapa 2 **na produção**.

### Etapa 2 — Migrações (SQL Editor, uma por vez, nesta ordem)
| Ordem | Arquivo | Observação |
|---|---|---|
| 1 | `19_exclusao_conta.sql` | só se a §4.5 item 4 mostrar RESTRICT; prerequisite do purge |
| 2 | `20_leitura_mesa_por_segredo.sql` | **regra: front novo depois** — se o front em produção ainda for o antigo, publicar banco primeiro é compatível (a 20 é fail-open no front atual) |
| 3 | `21_restringe_profiles.sql` | idem |
| 4 | `22_rate_limit_pedido.sql` | idem |
| 5 | `23_caixa_e_fechamento.sql` | cria `cash_sessions`/`cash_movements` |
| 6 | `24_seo_vitrine.sql` | se a §4.5 / diagnóstico mostrar pendente |
| 7 | (`04`, `10`, `13`, `17` se o diagnóstico acusar) | ordem numérica |
| 8 | `25_seguranca_plano.sql` | **só segurança**; compatível com front antigo |
| 9 | **edge `account-delete` v2** (Etapa 3) | **ANTES da 26** — ver nota abaixo |
| 10 | `26_exclusao_conta_lgpd.sql` | a última |

> **Por que a edge antes da 26:** a v1 usa `service_role`, que **desvia da RLS** — se a 26 rodar primeiro, uma exclusão durante a janela de deploy apagaria a loja direto (cascade no financeiro), exatamente o que a 26 existe para impedir. A v2 é *fail-closed*: sem a RPC (26 ainda não rodou) ela responde `500 "Rode a migração 26…"` e **não apaga nada**. Ordem edge→26 = janela sem risco.

### Etapa 3 — Edge functions (sua conta, `npx supabase …`)
1. `supabase functions deploy account-delete` (verify-jwt **LIGADO**) — obrigatório nesta fase.
2. As outras 7 que estiverem faltando (§4.3 lista os comandos e o `--no-verify-jwt` dos webhooks).
3. Segredos/webhooks do MP só na etapa do ciclo sandbox (§4.3–4.4).

### Etapa 4 — Front (Vercel) — **BLOQUEADO**
Depende de: (a) decisão do `vercel.json`, (b) decisão dos planos, (c) seu "gostei" no preview. Quando liberado: banco primeiro (feito), depois o push.

### Etapa 5 — Verificação (depois de cada bloco)
```sql
-- após 25
select tgname from pg_trigger
 where tgname in ('trg_guard_restaurant_billing','trg_table_limit');
-- após 26
select policyname from pg_policies where tablename = 'restaurants' order by 1;
select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'private'
   and p.proname in ('close_restaurant_account','purge_expired_accounts');
select jobname, schedule from cron.job where jobname = 'lgpd-purga-contas';
select financial_retention_days from private.retention_policy;
-- §4.5 itens 1-4 de novo
```
Smoke: excluir uma **loja de teste** pelo Settings e conferir 200 + túmulo invisível; depois ciclo sandbox MP (§4.4).

### Reversão (o que volta e o que não volta)
| Etapa | Como volta |
|---|---|
| **25** | script no próprio cabeçalho de `25_seguranca_plano.sql` (drop dos 2 triggers + 2 funções + restaurar corpo de `cancel_open_bill` do `git show <commit>:supabase/14_pagamentos_checkout.sql`) |
| **26** | script no cabeçalho de `26_exclusao_conta_lgpd.sql` (restaurar policies `01:324-351`, drop da coluna/constraint, drop das funções, drop de `private.retention_policy`, `select cron.unschedule('lgpd-purga-contas')`). ⚠️ **se já houver túmulo** (`status='excluido'`), o check antigo falha — antes de reverter, decidir o destino dessas linhas |
| **19** | voltar as 5 FKs para `RESTRICT` (só se a 19 causar problema; ela é prerequisite do purge) |
| **20–23** | policies/funções antigas estão no git (`git show <commit>:supabase/…`) — reverter = reaplicar o arquivo anterior |
| **edge** | `git checkout <commit anterior> && supabase functions deploy account-delete` (versões antigas ficam no histórico) |
| **front** | rollback instantâneo no Vercel (deployment anterior) |
| **segredos MP** | `update private.platform_secrets set …` com os valores guardados na Etapa 1 |
| **pg_cron** | `select cron.unschedule('lgpd-purga-contas');` |

⚠️ **Não rodar `pnpm test:db` contra produção** — a suíte é local (Docker) e está verde (17 arquivos / 172 asserções, 06/12/2026).
