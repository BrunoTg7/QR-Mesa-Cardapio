# Suíte de testes de RLS multi-tenant — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Provar por teste automatizado (pgTAP) que o isolamento multi-tenant por RLS vale para as 8 tabelas de núcleo, rodando em CI a cada push.

**Architecture:** Stack local do Supabase (`supabase start` via Docker) recebe as migrações soltas `01…17` por `psql` dentro do container; os testes vivem em `supabase/tests/*.sql` (pgTAP, transacionais, impersonação por `role` + `request.jwt.claims`) e rodam por `supabase test db`. Um runner fino em Node (`scripts/db-test.mjs`, sem dependências) orquestra tudo e é o que o CI executa.

**Tech Stack:** pgTAP + Supabase CLI 2.x (stack local) + Docker + Node 22 puro (`child_process`) + GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-10-28-testes-rls-multitenant-design.md`

## Global Constraints

- **Produção intocada:** migrações seguem sendo soltas em `supabase/*.sql` aplicadas com `supabase db query -f … --linked`; deploy de functions segue `--project-ref`. Nada vira pasta `migrations/`.
- **Sem dependências novas:** runner usa só módulos nativos do Node; nenhum `pnpm install`.
- **Ordem de migração:** arquivos de `supabase/` casando `^\d{2}_.+\.sql$` em ordem lexical (zero-padded cobre `01…17`; `diagnostico_*`/`fix_*` não casam e ficam de fora). Aplicação: pipe do conteúdo para `docker exec -i <container-db> psql -U postgres -v ON_ERROR_STOP=1 -q -f -` (falha = aborta).
- **Container do banco:** descoberto por `docker ps --filter "name=supabase_db_" --format "{{.Names}}"` (1º resultado).
- **CLI Supabase:** o runner tenta `supabase --version` (com `shell:true`, pois no Windows é `.cmd`) e, se falhar, usa `npx supabase`. No CI a action `supabase/action-setup@v1` põe `supabase` no PATH.
- **Padrão de todo arquivo de teste:** `begin;` → `create extension if not exists pgtap;` → `select plan(N);` → seed → blocos de impersonação → `select finish();` → `rollback;`. NUNCA sem transação (`set local` depende dela; o rollback também dá a limpeza/isolamento).
- **Impersonação:** `set local role authenticated;` + `set local request.jwt.claims to '{"sub":"<uuid>","role":"authenticated"}';` (anon: `set local role anon;` + claims `'{"role":"anon"}'`). Entre blocos: `reset role; set local request.jwt.claims to '';`.
- **Seed:** `auth.users` mínimo (`id`, `email` — colunas extras só se o schema local recusar) porque existem FKs (`restaurants.owner_id`, `restaurant_members.user_id`, `bills.closed_by` — `01_schema.sql:27,45,147`). IDs fixos por arquivo no intervalo `11111111-…`/`22222222-…` etc. com sufixo próprio do arquivo.
- **Regra de triagem de teste vermelho:** asserção **positiva** (o papel CONSEGUE…) — se discordar da policy, a **policy é fonte** e o teste é ajustado; asserção **cruzada/tenant** (A não vê B) — se falhar, o **teste é fonte**: bug real de produção, fix em commit separado (red→green). Nunca amolecer teste cruzado.
- **Mensagens TAP em pt-BR.** Pipeline atual (`pnpm format|typecheck|test|build`) intocado e verde; `.mjs`/`.sql` estão fora do escopo do oxfmt e do Vitest.
- **Docker obrigatório** (local e CI); porta padrão da stack 54321.

## Review Focus

1. **Migrações falhando em banco local fresco** (pg_cron, storage, `auth.*` — a stack local difere do cloud) → Task 1, passo 4: `node scripts/db-test.mjs` com `ON_ERROR_STOP=1` deve terminar exit 0; qualquer erro de migração aparece ali antes de qualquer teste.
2. **Runner/pgTAP indisponível** (`supabase test db` sem extensão ou sem arquivos) → Task 1, passo 2–4: `00_smoke.sql` com `plan(1)`/`ok(true)` precisa sair `1..1 … ok` no mesmo comando.
3. **Impersonação vazando fora de transação** (o teste "passaria" sem RLS aplicado) → Tasks 2–5: todo arquivo segue `begin/rollback` e **começa pelo caso positivo** (donoA lê A): se a impersonação falhasse, o positivo falharia primeiro e denunciaria.
4. **Expectativa inventada × policy real** (ex.: `orders` é legível via mesa ativa mesmo de outro tenant; `categories_select` é `using (true)`; `restaurant_payment_configs` é visível se há mesa ativa; `payment_transactions` select = qualquer membro) → regra de triagem acima aplicada em todas as Tasks 2–5, com a linha da policy citada na asserção correspondente.
5. **`supabase start` lento/instável no CI** (pull de ~10 imagens na primeira vez) → Task 6: o mesmo comando (`node scripts/db-test.mjs`) roda **localmente antes do push** (garantia do caminho); no CI, falha de ambiente é distinguida pela saída do `supabase start` no log do job `db-tests`.

---

### Task 1: Runner `scripts/db-test.mjs` + `pnpm test:db` + stack local + smoke

**Files:**
- Create: `supabase/config.toml` (via `npx supabase init`)
- Create: `supabase/tests/00_smoke.sql`
- Create: `scripts/db-test.mjs`
- Modify: `package.json` (script `test:db`)

**Interfaces:**
- Produces: comando `pnpm test:db` = `node scripts/db-test.mjs`, cwd = raiz do repo; **exit 0** só se migrações + `supabase test db` passarem; stdout/stderr herdados (sem bufferar log). Este é o mesmo comando que a Task 6 roda no CI.
- Produz também: `supabase/config.toml` (o CLI passa a achar o projeto; compatível com `db query --linked`, que guarda estado em `supabase/.temp/`).

- [ ] **Step 1: Criar o `config.toml` da stack local**

Run: `npx supabase init`
Expected: cria `supabase/config.toml` (o diretório já existe com os `.sql` — se o CLI recusar por conter arquivos, criar `supabase/config.toml` mínimo com `project_id = "qrmesacardapio"` e confirmar com `npx supabase status` que o CLI aceita).

- [ ] **Step 2: Escrever o teste smoke (futuro vermelho→verde do runner)**

`supabase/tests/00_smoke.sql`:

```sql
begin;
create extension if not exists pgtap;
select plan(1);
select ok(true, 'suíte pgTAP executa');
select finish();
rollback;
```

- [ ] **Step 3: Escrever `scripts/db-test.mjs`**

Comportamento exato (módulos nativos: `node:child_process`, `node:fs`, `node:path`):

1. Resolve a CLI (`supabase --version` com `shell:true`; se `status≠0`, `npx supabase --version` → prefixo fixado para o resto).
2. `supabase status --json` (shell:true) → se `status≠0`, roda `supabase start` com stdio herdado e espera healthy (o próprio start bloqueia).
3. `docker ps --filter "name=supabase_db_" --format "{{.Names}}"` → primeiro nome; vazio → mensagem clara + exit 1.
4. Migrações: `fs.readdirSync("supabase")`, filtra `^\d{2}_.+\.sql$`, ordena lexical, e para cada uma envia o conteúdo por **stdin** de `docker exec -i <container> psql -U postgres -v ON_ERROR_STOP=1 -q -f -` (`spawnSync`, `shell:true`); código ≠ 0 → imprime qual arquivo falhou e sai com o mesmo código.
5. `supabase test db` (stdio herdado) → exit com o código dele; se 0, imprime `[db-test] OK`.

- [ ] **Step 4: Rodar o runner de ponta a ponta**

Run: `pnpm test:db`
Expected: sobe a stack se preciso, aplica 17 migrações sem erro, `supabase test db` imprime TAP com `1..1` / `ok` do smoke e o processo termina **exit 0** com `[db-test] OK`.

- [ ] **Step 5: Commit**

```bash
git add supabase/config.toml supabase/tests/00_smoke.sql scripts/db-test.mjs package.json
git commit -m "test(rls): runner db-test.mjs + stack local + smoke pgTAP"
```

---

### Task 2: `01_restaurants.sql` + `02_members.sql`

**Files:**
- Create: `supabase/tests/01_restaurants.sql`
- Create: `supabase/tests/02_members.sql`

**Interfaces:**
- Consumes: runner da Task 1 (`pnpm test:db`).
- Produces: o padrão seed+impersonação que os arquivos 03–08 copiam (auth.users A/B, restaurants A/B, memberships por papel).

Seed de cada arquivo: `auth.users` (donoA, donoB, gerenteA, cozinhaA, caixaA, outsider), `restaurants` A (`owner_id`=donoA) e B (`owner_id`=donoB), memberships A (dono/gerente/cozinha/caixa) e B (donoB).

- [ ] **Step 1: Escrever `01_restaurants.sql` com as 9 asserções**

`select plan(9)` com (police: `01_schema.sql:325-351`):

1. positivo — `donoA` lê exatamente 1 restaurante e é o A (`is(count,1)` + `is(id,A)`);
2. positivo — `gerenteA` lê A (via `is_member`, `01:327`);
3. cruzado — `donoB` não lê A: contagem de `id=A` = 0;
4. cruzado — `outsider` (authenticated sem relação) lê 0 restaurantes;
5. — `anon` lê 0 de `restaurants` (policy é `to authenticated`, `01:326`);
6. cruzado — `donoA` `update` em B altera **0 linhas** (e o valor original segue igual);
7. positivo — `donoA` `update` em A altera 1 linha (`lives_ok` + contagem);
8. cruzado — `donoA` `delete` em B remove 0 linhas;
9. — `anon` `insert` em `restaurants` → `throws_ok('42501')`.

- [ ] **Step 2: Rodar e triar**

Run: `pnpm test:db`
Expected: PASS. Se falhar: asserção positiva → conferir policy e ajustar o teste; asserção cruzada → bug real (fix em commit separado, depois deste).

- [ ] **Step 3: Escrever `02_members.sql` com as 7 asserções**

`select plan(7)` com (policy: `01_schema.sql:370-392`):

1. positivo — `donoA` lê a equipe de A (≥ 4 linhas);
2. positivo — `gerenteA` lê a equipe de A (`01:375`);
3. positivo — `cozinhaA` lê a própria entrada (`user_id = auth.uid()`, `01:373`) e só ela (contagem = 1);
4. cruzado — `donoB` não lê nenhuma membership de A (0);
5. cruzado — `donoB` `insert` de membro em A → `throws_ok('42501')` (`is_owner` falso, `01:381`);
6. cruzado — `gerenteA` `update` no papel de um membro de A altera 0 linhas (escrita é só dono, `01:386`);
7. positivo — `donoA` `update` no papel de um membro de A altera 1 linha.

- [ ] **Step 4: Rodar e triar** (mesma regra do Step 2)

Run: `pnpm test:db` → Expected: PASS (16 asserções contando a Task 2 inteira).

- [ ] **Step 5: Commit**

```bash
git add supabase/tests/01_restaurants.sql supabase/tests/02_members.sql
git commit -m "test(rls): isolamento de restaurants e restaurant_members"
```

---

### Task 3: `03_cardapio.sql` + `04_orders.sql`

**Files:**
- Create: `supabase/tests/03_cardapio.sql`
- Create: `supabase/tests/04_orders.sql`

**Interfaces:**
- Consumes: padrão seed da Task 2; acrescenta ao seed: categorias e produtos (A: um `available=true` e um `available=false`; B: um indisponível), mesa A ativa, mesa B ativa e mesa B inativa, pedidos nelas.

- [ ] **Step 1: Escrever `03_cardapio.sql` com as 8 asserções**

`select plan(8)` com (policies: `01_schema.sql:418-458`):

1. positivo — `anon` lê categorias de A **e** de B (`using (true)`, público — `01:420`): contagem ≥ 2;
2. positivo — `anon` lê o produto disponível de A (1);
3. positivo — `anon` **não** lê o produto indisponível de A (0, `01:442`);
4. positivo — `donoA` lê o produto indisponível de A (member vê tudo);
5. cruzado — `outsider` não lê o produto indisponível de A (0);
6. cruzado — `cozinhaA` `insert` categoria em A → `throws_ok('42501')` (fora do array dono/gerente, `01:425`);
7. positivo — `gerenteA` `insert` categoria em A → `lives_ok`;
8. cruzado — `donoB` `update` produto de A altera 0 linhas.

- [ ] **Step 2: Rodar e triar** (regra global)

Run: `pnpm test:db` → Expected: PASS.

- [ ] **Step 3: Escrever `04_orders.sql` com as 9 asserções**

`select plan(9)` com (policies: `01_schema.sql:489-515` — leia os comentários `01:482-487`):

1. positivo — `anon` `insert` de pedido válido (restaurant A + mesa A ativa) → `lives_ok` (`01:502`);
2. **cruzado (chave)** — `anon` `insert` apontando `restaurant_id`=A com `table_id` da mesa de B → `throws_ok('42501')` (mesa de outro tenant, `01:506`);
3. positivo — `anon` `insert` com mesa **inativa** → `throws_ok('42501')` (`active = true`, `01:507`);
4. positivo — `anon` lê o pedido da mesa ativa de A (cliente do QR, `01:493-496`): contagem = 1;
5. — `anon` não lê o pedido da mesa **inativa** de B (0);
6. cruzado — `donoA` não lê o pedido da mesa inativa de B (0);
7. cruzado — `donoA` `update` de status do pedido de B altera 0 linhas (update é só membro, `01:514`);
8. positivo — `cozinhaA` `update` de status do pedido de A altera 1 linha (`is_member` qualquer papel);
9. cruzado — `outsider` `update` de status do pedido de A altera 0 linhas.

(Seed: pedido de A na mesa ativa; pedido de A na mesa inativa; pedido de B na mesa inativa — todos com `status='received'`.)

- [ ] **Step 4: Rodar e triar** (regra global)

Run: `pnpm test:db` → Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/tests/03_cardapio.sql supabase/tests/04_orders.sql
git commit -m "test(rls): isolamento de cardapio (categorias/produtos) e pedidos"
```

---

### Task 4: `05_caixa.sql` + `06_assinatura.sql`

**Files:**
- Create: `supabase/tests/05_caixa.sql`
- Create: `supabase/tests/06_assinatura.sql`

**Interfaces:**
- Consumes: padrão seed das tasks anteriores; acrescenta: conta (bill) de A, transação de pagamento de A (seed feita **fora** dos blocos de impersonação, direto como usuário padrão da transação), linha em `subscription_payments` de A (mesma forma).

- [ ] **Step 1: Escrever `05_caixa.sql` com as 10 asserções**

`select plan(9)` com (policies: `01_schema.sql:549-562` e `14_pagamentos_checkout.sql:236-241`):

1. positivo — `caixaA` `insert` de bill em A → `lives_ok` (`01:556`);
2. cruzado — `cozinhaA` `insert` de bill em A → `throws_ok('42501')` (array dono/gerente/caixa);
3. positivo — `caixaA` lê bills de A (≥ 1);
4. cruzado — `donoB` não lê bills de A (0);
5. positivo — `gerenteA` `update` de bill de A altera 1 linha (`01:561`);
6. cruzado — `caixaA` `update` de bill de A altera **0 linhas** (update é só dono/gerente, `01:561` — comportamento atual, documentado pelo teste);
7. positivo — `caixaA` lê `payment_transactions` de A (≥ 1, `14:238`);
8. cruzado — `outsider` não lê `payment_transactions` de A (0);
9. — `anon` `select` de `payment_transactions` → `throws_ok('42501')` (grant revogado, `14:240-241`);
10. — `caixaA` `insert` em `payment_transactions` → `throws_ok('42501')` (só service_role escreve).

(Logo: `select plan(10)` neste arquivo.)

- [ ] **Step 2: Rodar e triar** (regra global)

Run: `pnpm test:db` → Expected: PASS.

- [ ] **Step 3: Escrever `06_assinatura.sql` com as 5 asserções**

`select plan(5)` com (policy: `15_plano_checkout.sql:66-72`):

1. positivo — `donoA` lê `subscription_payments` de A (≥ 1);
2. cruzado — `donoB` não lê as de A (0);
3. cruzado — `gerenteA` não lê (0 — leitura é `is_owner`, `15:68`);
4. — `authenticated` (qualquer) `insert` → `throws_ok('42501')` (escrita revogada, `15:71`);
5. — `anon` `select` → `throws_ok('42501')` (revoke all, `15:70`).

- [ ] **Step 4: Rodar e triar** (regra global)

Run: `pnpm test:db` → Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/tests/05_caixa.sql supabase/tests/06_assinatura.sql
git commit -m "test(rls): isolamento de caixa/pagamentos e assinatura"
```

---

### Task 5: `07_pagamento_config.sql` + `08_table_pins.sql`

**Files:**
- Create: `supabase/tests/07_pagamento_config.sql`
- Create: `supabase/tests/08_table_pins.sql`

**Interfaces:**
- Consumes: padrão seed; seed especial: **B sem mesas ativas** (só mesa inativa) — é o que permite testar a borda `exists(mesa ativa)` da policy.

- [ ] **Step 1: Escrever `07_pagamento_config.sql` com as 7 asserções**

`select plan(7)` com (policies: `14_pagamentos_checkout.sql:66-86`):

1. positivo — `anon` lê a config de A (PWA gera o Pix — mesa ativa existe, `14:70-74`): = 1;
2. positivo — `anon` **não** lê a config de B (sem mesa ativa e sem vínculo): 0;
3. positivo — `donoA` `update` da chave Pix de A → `lives_ok` / 1 linha (`14:85`);
4. positivo — `gerenteA` `update` em A → 1 linha (comportamento atual documentado: gerente PODE trocar a chave);
5. cruzado — `caixaA` `update` em A altera 0 linhas (`14:85`);
6. cruzado — `cozinhaA` `update` em A altera 0 linhas;
7. cruzado — `donoB` `update` em A altera 0 linhas.

- [ ] **Step 2: Rodar e triar** (regra global)

Run: `pnpm test:db` → Expected: PASS.

- [ ] **Step 3: Escrever `08_table_pins.sql` com as 6 asserções**

`select plan(6)` com (policies: `11_seguranca_comanda.sql:134-153`; confira também os `grant`/`revoke` logo após a policy antes de fixar a asserção de `anon`):

1. positivo — `donoA` lê os PINs das mesas de A (≥ 1);
2. positivo — `cozinhaA` lê PINs de A (membro qualquer papel, `11:139`);
3. cruzado — `donoB` não lê PINs de A (0);
4. — `anon` `select` de `table_pins` → `throws_ok('42501')` se não houver grant para anon; se houver grant, afirmar contagem 0 e registrar no comentário do teste;
5. cruzado — `donoB` `update` de PIN de A altera 0 linhas (`for all` + `is_member`, `11:145-153`);
6. positivo — `donoA` `update` de PIN de A altera 1 linha.

- [ ] **Step 4: Rodar e triar** (regra global)

Run: `pnpm test:db` → Expected: PASS — **suíte completa: 8 arquivos de cobertura + smoke, ~50 asserções.**

- [ ] **Step 5: Commit**

```bash
git add supabase/tests/07_pagamento_config.sql supabase/tests/08_table_pins.sql
git commit -m "test(rls): isolamento de config de pagamento e PINs de mesa"
```

---

### Task 6: Job `db-tests` no CI + nota no AGENTS.md

**Files:**
- Modify: `.github/workflows/ci.yml`
- Modify: `AGENTS.md` (1 linha na seção de scripts/code quality)

**Interfaces:**
- Consumes: `node scripts/db-test.mjs` da Task 1 (mesmo comando, sem args, sem env).

- [ ] **Step 1: Adicionar o job ao workflow**

Bloco exato a somar ao nível de `jobs:` (paralelo ao `build`, que permanece idêntico):

```yaml
  db-tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 22

      - uses: supabase/action-setup@v1

      - name: Suíte RLS (pgTAP via stack local)
        run: node scripts/db-test.mjs
```

Sem `pnpm install` (sem dependências), sem secrets.

- [ ] **Step 2: Validar o caminho do CI localmente**

Run: `node scripts/db-test.mjs`
Expected: exit 0, `[db-test] OK` (é exatamente o passo do job).

- [ ] **Step 3: Nota no AGENTS.md**

Adicionar na seção de comandos: `pnpm test:db` — suíte de RLS (pgTAP); exige Docker com a stack local (o CI roda o mesmo `node scripts/db-test.mjs`).

- [ ] **Step 4: Pipeline completo antes do push**

Run: `pnpm format && pnpm typecheck && pnpm test && pnpm build`
Expected: tudo verde.

- [ ] **Step 5: Commit e push**

```bash
git add .github/workflows/ci.yml AGENTS.md
git commit -m "ci: job db-tests com suíte RLS (pgTAP + supabase local)"
git push
```

- [ ] **Step 6: Conferir o Actions**

Abrir `https://github.com/BrunoTg7/QR-Mesa-Cardapio/actions` e confirmar os **dois jobs verdes** (`build` e `db-tests`) no commit do push. Se `db-tests` falhar: ler o log do `supabase start`/psql (Review Focus 1 e 5), corrigir, repetir Steps 4–6.

---

### Task 7: Fechamento

- [ ] **Step 1: Estado final**

Run: `git status -sb` (só `.env.example` modificado, nunca commitado) + `git log --oneline -6`.
Expected: working tree limpa além do `.env.example`; commits das 7 tasks empurrados.

- [ ] **Step 2: Atualizar a triagem**

Marcar em `docs/revisoes/2026-10-28-triagem-rodada1.md` o item P0 "suíte de testes de RLS" como **RESOLVIDO** (com o commit), commitar e pushar.

```bash
git add docs/revisoes/2026-10-28-triagem-rodada1.md
git commit -m "docs: RLS suite resolvida — P0 da triagem marcado"
git push
```
