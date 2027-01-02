# Suíte de testes de RLS multi-tenant (pgTAP + Supabase local) - design (2026-10-28)

## 1. Contexto e decisões

A revisão externa (rodada 1, `docs/revisoes/2026-10-28-triagem-rodada1.md`)
confirmou como **único P0 técnico de código puro** que não existe **nenhuma
suíte automatizada provando o isolamento RLS** - os 150 testes atuais são
Vitest do front. Multi-tenant sem teste de policy = o pior vazamento
possível está sem rede.

Decisões registradas na conversa:

- **Forma A (escolhida): pgTAP + stack local do Supabase no CI.** Descartadas
  B (SQL puro com `DO`/`RAISE` - verboso, sem runner) e C (Vitest +
  `service_role` contra stack local - impersonação menos real, suíte lenta e
  mistura front com banco).
- **Não mexer no fluxo de produção:** os arquivos `supabase/0*.sql…17`
  continuam soltos e sendo aplicados com `supabase db query -f --linked`;
  **nada** vira pasta `migrations/`, e o `config.toml` novo é só da stack
  local (o link de produção fica em `supabase/.temp/`, já gitignored).
- **O CI é o gate.** Rodar localmente é opcional e exige Docker; nenhum
  segredo é necessário (só Docker + imagens públicas).
- **Se um teste expuser bug real:** o teste fica vermelho e o fix vem em
  commit separado (red → green). Nunca amolecer a asserção para passar.

## 2. Setup (infra)

- `supabase init` → **`supabase/config.toml` commitado** (não afeta
  `db query --linked` nem `functions deploy --project-ref`).
- Diretório **`supabase/tests/*.sql`** - arquivos pgTAP descobertos pelo
  runner `supabase test db`.
- **`scripts/db-test.mjs`** (Node puro, `child_process`, sem dependências):
  1. `supabase status --json` - se a stack não estiver de pé, `supabase start`
     e espera healthy; lê a URL/instância do Postgres de lá;
  2. aplica as migrações **em ordem lexical** (zero-padded: `01…17`,
     excluindo `diagnostico_*`/`fix_*`) via `psql` **de dentro do container**
     da stack local;
  3. roda `supabase test db`; propaga o exit code (stdout herdados).
- `package.json`: `"test:db": "node scripts/db-test.mjs"`.

## 3. Impersonação e seed

- Papel: `set local role authenticated;` (ou `anon`) +
  `set local request.jwt.claims to '{"sub":"<uuid>","role":"authenticated"}';`
  - o `auth.uid()` lê a claim, então os usuários de teste são UUIDs
  seedados.
- **Seed mínimo por arquivo:** Restaurante **A** e **B**, um membro de cada
  papel (dono, gerente, cozinha, caixa), mesas mínimas e um pedido/conta
  quando a tabela exigir. As FKs para `auth.users` existem mesmo
  (`restaurants.owner_id`, `restaurant_members.user_id`, `bills.closed_by` -
  `01_schema.sql:27,45,147`), então o seed insere a linha mínima de
  `auth.users` (id + email) para cada usuário de teste.
- **Cada arquivo é autocontido e isolado**: dados com sufixo único (uuid do
  teste) e cleanup no fim - um arquivo nunca depende do estado que outro
  deixou.

## 4. Cobertura - rodada 1 (matriz papel × tabela)

| Arquivo de teste | Tabela(s) | O que prova |
|---|---|---|
| `01_restaurants.sql` | `restaurants`, `restaurants_public` | anon só lê a pública; dono A não lê e não edita B |
| `02_members.sql` | `restaurant_members` | dono B não altera membros de A; só dono muda papel |
| `03_cardapio.sql` | `categories`, `products` | CRUD só na própria loja; cruzado negado/vazio |
| `04_orders.sql` | `orders`, `order_items` | anon insere só na mesa certa da loja; cozinha do A lê só A; A não lê pedidos de B |
| `05_caixa.sql` | `bills`, `payment_transactions` | escrita do caixa/membro da própria loja; cruzado negado |
| `06_assinatura.sql` | `subscription_payments` | só o dono da própria loja lê o histórico |
| `07_pagamento_config.sql` | `restaurant_payment_configs` | select = membro (anon de propósito no PWA); update = dono/gerente; caixa não edita |
| `08_table_pins.sql` | `table_pins` | leitura/escrita só membro da própria loja |

**Padrão de asserção:** escrita → `lives_ok` (permitido) e `throws_ok` ou
contagem inalterada (negado); **leitura cruzada → contagem `= 0`** (RLS
silencioso: provar *vazio*, não só erro). Todo arquivo testa também o caso
positivo (o próprio dono CONSEGUE ler/escrever - senão um "tudo negado"
também passaria).

## 5. CI

Job **`db-tests`** novo no `.github/workflows/ci.yml`, paralelo ao `build`:

1. `actions/checkout@v4`
2. `actions/setup-node@v4` (node 22 - só pra rodar o script)
3. `supabase/action-setup@v1` (CLI)
4. `node scripts/db-test.mjs`

Sem `pnpm install` (o script não tem dependências), sem segredos. `supabase
start` puxa as imagens na primeira execução (~1–2 min). O job `build`
existente fica intacto.

## 6. Fora de escopo (rodada 1)

- Storage, realtime, `pg_cron` e checagem isolada das RPCs `security definer`
  (entram numa rodada 2 se valer).
- Mover os `.sql` para `migrations/` ou mudar como produção aplica migrações.
- Testes unitários do próprio `db-test.mjs` (script fino: a validação dele é
  ele rodando no CI; a suíte de verdade é o pgTAP).
- Rate limit por IP, chave Pix restrita a dono, alerta do fail-open - outros
  achados da triagem, em planos próprios quando aprovados.

## 7. Critérios de aceite

- `supabase/tests/` com os 8 arquivos da §4, cobrindo a matriz de papéis,
  incluindo os casos positivos;
- `pnpm test:db` sobe a stack, aplica `01…17` e roda os testes com exit 0;
- `ci.yml` com o job `db-tests` verde **paralelo** ao `build`, sem segredos;
- `config.toml` commitado; fluxo de produção (`db query --linked`, deploy de
  functions) inalterado; `supabase/.temp/` segue gitignored;
- pipeline atual (`format`, `typecheck`, `test`, `build`) verde;
- defeitos descobertos corrigidos em commits separados (red → green);
- `AGENTS.md` ganha a linha de que `pnpm test:db` exige Docker.
