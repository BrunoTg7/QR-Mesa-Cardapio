# S1 - Assinatura, Trial de 7 Dias e Limite de Mesas por Plano

Data: 2026-10-02
Status: aprovado em design, aguardando revisão do spec

## Contexto

O QR Mesa Cardápio cobra R$ 49,90 (Básico) e R$ 89,90 (Profissional), mas nada disso
está implementado:

- O trial de 7 dias é **só texto** na landing page (`src/PublicSite.tsx:154`). Não existe
  data de expiração, nem bloqueio de acesso ao painel. Um restaurante `inadimplente`
  continua operando normalmente - o único efeito de `status` hoje é esconder o cardápio
  público da view `restaurants_public`.
- O limite de 15 mesas é uma constante fixa `MAX_ACTIVE_TABLES` aplicada a **todos**,
  inclusive Profissional (que a landing promete "ilimitado"). O aviso é um botão
  desabilitado com tooltip + `window.alert()`, sem modal de upgrade.
- Não é possível excluir uma mesa na UI - só desativar.

Este sub-projeto fecha o ciclo de cobrança: trial com data real, bloqueio visível,
limite de mesas respeitando o plano, e o cardápio público caindo junto com o painel.

Decomposição de onde isto vive (do levantamento completo da roadmap): este é o **S1**
de 7 sub-projetos. Os demais (theme engine, estúdio de QR, cardápio programado,
estoque, cross-sell, NPS, impressão térmica) ficam para os próximos ciclos.

## Escopo

### Entra

1. Trial de 7 dias com expiração real (`trial_ends_at`) e bloqueio do painel.
2. Tela de bloqueio única para `trial vencido` e `inadimplente`.
3. Limite de mesas **por plano**: 15 no Básico, ilimitado no Profissional, com modal
   de upgrade na 16ª.
4. Excluir mesa na UI.
5. Banner de contagem regressiva durante o trial.
6. Faixa de "trials vencendo em 7 dias" no SuperAdmin.
7. Cardápio público (e QR da mesa) cai junto quando a assinatura não está ativa.

### Fica de fora

- **Checkout/gateway de pagamento.** O CTA de todos os pontos leva para `/planos`;
  o pagamento é resolvido fora e o super admin marca `ativo` na tela existente. A
  estrutura fica pronta para um gateway depois.
- Edição de `plan`/`monthly_price` pelo SuperAdmin (hoje só `status` é editável).
- Qualquer endurecimento de RLS/escrita no banco para restaurante bloqueado
  (ver "Decisões" abaixo).
- Runner de testes automatizados (ver "Verificação").

## Decisões de design

| # | Decisão | Racional |
|---|---|---|
| D1 | Coluna `trial_ends_at` **sem `default`**, escrita pelo trigger `handle_new_user` | O insert do restaurante acontece no banco, não na front; mandar data da front seria manipulável |
| D2 | Restaurantes existentes ganham **carência**: `now() + 7 days` | Ninguém é bloqueado de surpresa no próximo login |
| D3 | Restaurantes já `ativo` ou `inadimplente` **não** recebem `trial_ends_at` | O `status` manda para eles; a data só é lida quando `status = 'teste'` |
| D4 | Fonte de verdade = **predicado de leitura**, não job/cron nem status materializado | Sem pg_cron, sempre correto, e não perde a informação "estava em trial" que o dashboard usa |
| D5 | Gate é **tela cheia** que mantém a URL (como o `MfaGate`), não redirect | F5 volta para a mesma tela; nada de loop de redirect |
| D6 | MFA avaliado **antes** da assinatura | Não vaza estado de cobrança para quem não passou do 2FA |
| D7 | Botão "Nova mesa" **não** fica desabilitado no limite - vira porta de entrada do modal | Botão apagado com tooltip não explica nada e não gera conversão |
| D8 | Guarda do limite em **duas camadas** (UI + `syncTables` tipada) | Duas abas abertas passam por baixo da UI |
| D9 | `syncTables` passa a retornar `{ code, message } \| null` | Permitir que `App.tsx` abra o modal para `table_limit` em vez de `alert()` genérico |
| D10 | CTA único de cobrança = **`/planos`** | Decisão de negócio do usuário; pagamento manual hoje |
| D11 | Cardápio público: **mensagem única** para slug inexistente e para suspenso | Não dá para distinguir sem quebrar o filtro da view, e distinguir vaza que o restaurante existe |
| D12 | Gate é **camada de UI + view pública**, sem mudar RLS | O bloqueio de negócio é "cardápio cai e painel fecha", não revogar acesso aos dados do dono sobre os próprios dados |
| D13 | SuperAdmin marcar `Teste` **reescreve** `trial_ends_at = now() + 7 days` | Botão natural de "dar mais 7 dias" para o suporte |
| D14 | `trial_ends_at = null` + `status = 'teste'` → `vencido` | Defensivo para legado que nunca passou pelo backfill |
| D15 | Sem vitest em S1 | O repo não tem test runner nenhum; introduzir framework é escopo separado |
| D16 | O "escape" do bloqueio e do modal de limite aponta para **`/planos`** | Não existe canal de suporte fixo no repo; `/planos` já concentra o FAQ. Quando houver canal, vira uma constante em `subscription.ts` |

## Modelo de dados

### Migração `supabase/04_trial_assinatura.sql`

Idempotente (re-run seguro), estilo dos `02`/`03`, 5 seções:

```sql
-- 1. Coluna
alter table public.restaurants
  add column if not exists trial_ends_at timestamptz;

-- 2. Carência dos existentes (guardado: re-run não estende quem já tem data)
update public.restaurants
   set trial_ends_at = now() + interval '7 days'
 where trial_ends_at is null
   and status = 'teste';

-- 3. create or replace function private.handle_new_user()
--    Corpo integral do 02_identidade_publicacao.sql:71-128, acrescido de
--    trial_ends_at no INSERT:
--      (owner_id, name, slug, city, plan, status, monthly_price, trial_ends_at)
--      values (new.id, v_rest_name, v_slug, null, v_plan, 'teste',
--              case when v_plan = 'profissional' then 89.90 else 49.90 end,
--              now() + interval '7 days')

-- 4. create or replace view public.restaurants_public
--    Colunas idênticas ao 03_perfil_publico.sql:28-29 + predicado novo:
--      where status = 'ativo'
--         or (status = 'teste' and trial_ends_at > now())

-- 5. grant select on public.restaurants_public to anon, authenticated;
```

### Predicado único de ativação

```
ativa = status = 'ativo'
     or (status = 'teste' and trial_ends_at > now())
```

Aplicado em **três** pontos - listados aqui porque é o único risco de omissão da
abordagem escolhida:

1. `src/lib/auth.ts` → `fetchMembership` (carrega `trial_ends_at` para o gate do painel)
2. `src/lib/realdata.ts` → `fetchPublicRestaurant` (na verdade já é aplicado pela view;
   o front só recebe `null`)
3. `src/Operations.tsx` → `SuperAdmin` (contagens e badges, via `subscriptionState()`)

## Componentes

### `src/lib/subscription.ts` (novo)

Fonte única do predicado no front. Nada mais no código deve comparar `status` ou
`trial_ends_at` na mão.

```ts
export type SubscriptionState =
  | "ativo"
  | "trial"
  | "vencido"
  | "suspenso"
  | "desconhecido";   // banco ainda sem a migração 04 - ver "Riscos"

export function subscriptionState(restaurant: {
  status: string;
  trial_ends_at: string | null | undefined;
}): SubscriptionState;

export const BASIC_TABLE_LIMIT = 15;
export function tableLimit(plan: string): number | null; // null = ilimitado
```

Mapeamento:

- `desconhecido` → `trial_ends_at === undefined` (a coluna nem chegou do banco) e
  `status === "teste"`. **Fail-open**: acesso liberado, banner não renderiza.
- `ativo` → `status === "ativo"`
- `trial` → `status === "teste"` e `trial_ends_at > agora`
- `vencido` → `status === "teste"` e (`trial_ends_at <= agora` ou `null`)
- `suspenso` → `status === "inadimplente"`

Como `undefined` e `null` são distinguíveis: o PostgREST só inclui a chave da coluna
quando ela foi selecionada. Coluna selecionada e vazia → `null`; coluna nem pedida
(cadeia de fallback) → `undefined`. Portanto `normalizeRestaurant` **não** pode
defaultar `undefined` para `null`.

### `src/MfaGate.tsx` / `src/SubscriptionGate.tsx`

`SubscriptionGate` (novo) espelha o visual do `NoRestaurant`/`MfaGate`: tela cheia,
fundo `#f8f8f5`, logo "QR Mesa Cardápio", max-width 430px. Não renderiza nada se o
estado for `desconhecido` (fail-open, ver "Riscos").

| Estado | Título | Subtexto | CTA principal |
|---|---|---|---|
| `vencido` | Seu período de teste terminou | "7 dias de acesso completo, sem cartão. Assine para religar seu cardápio." | **Ver planos** → `/planos` |
| `suspenso` | Assinatura suspensa | "Regularize o pagamento para religar o acesso ao painel e ao cardápio." | **Ver planos** → `/planos` |

Abaixo do CTA, na mesma tela:

- Link discreto **"Já pagou? Ver planos"** → `/planos`. **Não há canal de suporte
  fixo no repo** (nenhum `wa.me` com número, nenhum `mailto:` de contato), então o
  escape da tela de bloqueio é a própria `/planos` - que já concentra o FAQ. Se um
  canal passar a existir, é uma constante só para trocar (D16).
- Botão **Sair** → `logout` (idêntico ao `NoRestaurant`).

Acontece junto: botão **"Já fiz o pagamento"** → chama `refreshMembership()` (o
`setMembershipVersion` que já existe em `App.tsx:677`) para recarregar o estado sem
relogar.

**Expiração com a aba aberta:** enquanto `estado === "trial"`, um `useEffect` agenda
`setTimeout` para exato `trial_ends_at - Date.now()` e força re-render. Sem polling.
Se o `setTimeout` passar de ~24h (limite de `setTimeout` em alguns browsers), agenda
em blocos de 12h.

### Encaixe no roteador - `src/App.tsx`

Ramais do `isPanelRoute` (`:686`), ordem exata:

```
!authReady                     → BootScreen
!session                       → BootScreen "Redirecionando..."
!membershipChecked             → BootScreen "Carregando restaurante..."
!membership                    → NoRestaurant (inalterado)
superWithoutRestaurant         → BootScreen "Redirecionando..."
subscriptionState(...) ∉ {"ativo", "desconhecido"} → <SubscriptionGate />   ← NOVO
!allowedSections.includes(sec) → BootScreen "Sem permissão..."
```

- Gate **antes** de `allowedSections` e **antes** de qualquer coisa que monte o painel.
- O mesmo gate também protege o ramo `isConfigRoute` (`:622`), entre `membershipChecked`
  (`:627`) e o `return` - senão dava para editar o restaurante pelo buraco das
  configurações de conta.
- Super admin não passa por ele: rotas `isSuperRoute` são avaliadas antes
  (`:574`) e não têm membership.
- Rotas de demonstração (`/mesa/N`, `/cardapio/casa-do-patio`) não tocam nisso.
- A URL não muda (D5).

### `src/PlanLimitModal.tsx` (novo)

Arquivo próprio - `Operations.tsx` já tem 2474 linhas. Visual espelha o modal de
fechamento de conta (`fixed inset-0 z-50 flex items-center justify-center
bg-[#10251b]/55 p-4` + `rounded-2xl bg-white p-6 shadow-2xl`).

- Título: **Limite do plano atingido**
- Corpo: "Seu plano **Básico** permite até **15 mesas ativas**. O plano
  **Profissional** não tem limite de mesas - nem de QR Codes."
- **Ver planos** → `go("/planos")` (primário) + **Fechar** (secundário)
- Rodapé discreto: "Já pagou? Veja as condições em Planos" → `go("/planos")`
  (sem canal de suporte fixo no repo, ver D16)

Componente recebe `open`, `onClose`, `go`. Sem estado próprio.

### `src/Operations.tsx` - `Cashier`

**Nova prop:** `plan: string` (passada por `App.tsx:994`, que já tem
`restaurant.plan`).

**Botão "Nova mesa"** (`:428-446`) - deixa de usar `disabled`/`title`:

```ts
const limit = tableLimit(plan);
const atLimit = limit !== null && activeTables >= limit;
onClick={() => atLimit ? setPlanLimitOpen(true) : setEditingTable({...})}
```

**Novo link "Excluir"** no card da mesa (`:590-603`), entre "Editar" e "Imprimir
ficha", mesma tipografia `text-[10px] font-bold text-[#3d7549] hover:underline`
(mudar a cor para `text-[#bd6a4d]` para separar a ação destrutiva):

1. Se a mesa tem pedidos **ativos** (`orders.some(o => o.table === item.id)`): não
   chama `onTables`, mostra `window.alert("Mesa com pedidos em andamento. Finalize
   ou desative antes de excluir.")`.
2. Senão `window.confirm("Excluir a Mesa 07? Ela sai do cadastro e os QR Codes dela
   param de abrir.")` - padrão já usado no Manager.
3. Confirmando → `onTables(tables.filter(t => t.id !== item.id))`.

Mantém o warning já existente dentro do modal de edição (`:685-689`).

### `src/lib/realdata.ts`

- `MAX_ACTIVE_TABLES` (`:16-18`) **apagado**; importado de `subscription.ts` como
  `BASIC_TABLE_LIMIT` onde ainda for citado.
- `syncTables` ganha `plan: string` no `ctx` e o guard vira:

```ts
export type SyncTablesResult =
  | { code: "table_limit" | "table_has_orders"; message: string }
  | null;
```

  - `table_limit` → `activeNow > limit && activeNow > activeBefore` com
    `limit = tableLimit(plan)`; `null` (Profissional) não trava.
  - `table_has_orders` → o retorno atual do erro de FK `23503`.
  - Qualquer outro erro de Supabase continua como `{ code: "db", message }`.

- `AdminRestaurant` (`:661`) ganha `trialEndsAt: string | null | undefined`;
  `fetchAdminRestaurants` (`:674`) inclui `trial_ends_at` no select **com cadeia de
  fallback**: se o select falhar (coluna inexistente), repete sem `trial_ends_at` -
  mesmo padrão do `fetchMembership`. Sem isso o SuperAdmin inteiro fica numa tela de
  erro "Tentar novamente" infinita enquanto a migração não roda.
- `updateAdminRestaurantStatus` (`:697`): quando o novo valor for `"teste"`, o payload
  vira `{ status: 'teste', trial_ends_at: ... now() + 7 dias }` (D13). Se esse update
  falhar (coluna inexistente), **repete escrevendo só `status`** e só então devolve o
  erro. Nos outros valores, escreve só `status` direto.

### `src/App.tsx`

- `onPanelTables` (`:754`) passa a assinar `SyncTablesResult`: verifica o `code`
  **antes** de repassar ao `notify` - `table_limit` → `setPlanLimitOpen(true)`;
  os demais codes caem no `window.alert` de sempre. O helper `notify` (`:709`)
  continua aceitando `string | null` e é inalterado: os outros handlers
  (`createOrder`, `updateOrderStatus`, `closeBill`, `syncProducts`, `syncCategories`)
  não mudam.
- Banner de trial, dentro do `<main>` (`:940`), antes do `{panel.loading ...}`:

  - Renderiza só se `subscriptionState(restaurant) === "trial"`. Se for
    `desconhecido` (sem migração), **não** renderiza - não há dias confiáveis para
    mostrar.
  - Fundo `#fff8e8`, borda `1px solid #f0e2bd`, texto `#7a5c1e`, canto `rounded-xl`,
    padding `px-4 py-3`, flex com texto à esquerda e botão à direita (empilhado em
    mobile).
  - Copy por `Math.ceil((trialEnd - agora) / 86400000)`:
    `> 1` → "Seu teste termina em {n} dias"; `=== 1` → "Seu teste termina amanhã";
    `<= 0` → "Seu teste termina hoje" (não deveria aparecer: nesse ponto o gate assume).
  - Botão **Ver planos** → `go("/planos")`.
  - Sem X de fechar, sem polling - re-renderiza junto com o gate.
- Passa `plan={restaurant.plan}` ao `<Cashier>` e mantém `onPanelTables` assinando o
  novo retorno tipado.

### `src/lib/auth.ts`

- Tipo `Restaurant` (`:5-23`) e `normalizeRestaurant` (`:35-38`) ganham
  `trial_ends_at?: string | null` - **opcional**, porque a cadeia de fallback pode
  entregar um registro sem a chave. `undefined` (não veio) ≠ `null` (veio vazia);
  ver "Riscos" item 1.
- `MEMBER_RESTAURANT_FIELDS` (`:249`) inclui `trial_ends_at` no **primeiro** select da
  cadeia; os dois selects legados (sem a coluna) continuam como estão.

### `src/Operations.tsx` - `SuperAdmin`

- Badge de status passa a refletir `subscriptionState()`:

  | state | rótulo | cor |
  |---|---|---|
  | `ativo` | Ativo | `bg-[#e7f5e8] text-[#4c8a55]` |
  | `trial` | `Teste · {n}d` | `bg-[#e9f1fb] text-[#6585b0]` |
  | `desconhecido` | Teste | `bg-[#e9f1fb] text-[#6585b0]` |
  | `vencido` | Vencido | `bg-[#fff0e8] text-[#d07c57]` |
  | `suspenso` | Inadimplente | `bg-[#fff0e8] text-[#d07c57]` |

- Filtro (`:2362`) ganha a opção **Vencido**: `Todos / Ativo / Teste / Vencido /
  Inadimplente`. O filtro casa pelo `state` derivado, não pelo rótulo cru - e
  `desconhecido` casa com **Teste** (é um teste, só não se sabe quando vence).
- Stat "Em período de teste" (`:2280`) conta só `state === "trial"`. MRR e
  "Restaurantes ativos" inalterados.
- **Faixa "Trials vencendo em até 7 dias"**: card branco novo
  (`rounded-2xl border border-[#e8ece5] bg-white p-6`), renderizado entre os stats e o
  grid do gráfico, **apenas se houver item**. Conteúdo: título, e para cada trial com
  `0 <= diasRestantes <= 7`: nome + "vence hoje"/"falta {n} dias" + plano. Sem ações
  (a ação é o seletor de status da tabela).
- O seletor de status (`:2439`) continua funcionando; só passa a escrever a data ao
  voltar para `Teste`.

### `src/PublicSite.tsx`

`RestaurantPage`, ramo `!restaurant` (`:654-658`):

- Título: **"Cardápio temporariamente indisponível"**
- Subtexto: "Este cardápio não está acessível no momento. Tente novamente em instantes."
- Botão **Tentar novamente** → `window.location.reload()`

Substitui "Cardápio não encontrado." (D11). Não muda mais nada na página.

## Fluxo de dados

```
signup → auth.users insert → trigger handle_new_user
       → restaurants (status='teste', trial_ends_at = now()+7d)

login  → fetchMembership (select incl. trial_ends_at; fallback sem a coluna)
       → App: subscriptionState()
            "trial"        → banner + painel aberto
            "desconhecido" → painel aberto, sem banner
            "vencido"/"suspenso" → SubscriptionGate

QR     → fetchPublicRestaurant → restaurants_public (predicado no banco)
       → linha? página pública  |  null? "indisponível"

16ª mesa → Cashier (tableLimit) → PlanLimitModal
         → (segunda aba) syncTables → { code: "table_limit" } → mesmo modal

super admin → updateAdminRestaurantStatus('Teste') → status + trial_ends_at (+7d)
            → (Ativo/Inadimplente) → só status
```

## Erros e edge cases

| Caso | Comportamento |
|---|---|
| Relógio do cliente divergente do servidor | Gate do painel usa `Date.now()` local; a view usa `now()` do servidor. Divergência de segundos na borda do vencimento é aceita |
| Dono paga em outra aba e volta | Botão "Já fiz o pagamento" → `refreshMembership()`. Sem polling |
| `trial_ends_at` nulo com `status='teste'` | `vencido` (D14) |
| Duas abas criando a 16ª mesa | `syncTables` retorna `table_limit` → modal |
| Mesa com pedidos ativos, tentativa de excluir | Alerta, não chama `onTables` |
| Mesa com histórico (FK `23503`) | `table_has_orders` → "Essa mesa tem pedidos no histórico. Desative a mesa em vez de apagá-la." |
| Número de mesa reaproveitado | Só acontece para mesa **sem** histórico (as com histórico não são apagáveis). QR antigo de mesa apagada passa a apontar para a nova de mesmo número - aceito |
| Banco sem a migração 04 | `desconhecido` → painel abre, sem banner, sem gate (fail-open). Ver "Riscos" 1 |
| Relogar durante o trial | Estado recalculado normalmente; nada de estado persistido no front |

## Riscos

1. **Banco sem a migração 04.** `trial_ends_at` não é selecionável, então as cadeias
   de fallback existentes (`fetchMembership`, `fetchAdminRestaurants`) caem para um
   select sem a coluna e `normalizeRestaurant` recebe `undefined` (não `null`).
   `subscriptionState` mapeia isso para `desconhecido` → **fail-open**: o painel abre
   e o gate não renderiza. Só se bloqueia com dado real. Corolários obrigatórios:
   - `normalizeRestaurant` **não** pode defaultar `undefined` para `null`.
   - O banner não renderiza em `desconhecido` (não há nº de dias confiável).
   - O SuperAdmin cai no fallback do select, não numa tela de erro.
   Enquanto a migração não roda, o produto funciona como hoje, sem trial.
2. **Migração manual.** Como as demais, o 04 roda no Dashboard. Enquanto não rodar,
   o comportamento é o do item acima (acesso preservado). `PUBLICACAO.md` ganha o item.
3. **Super sem trial.** Se o super admin marcar `Teste` num restaurante já `ativo`,
   ele ganha 7 dias novos - é intencional (D13).
4. **`setTimeout` longo.** Browsers cortam timers acima de ~24h (32-bit ms). Agendar em
   blocos de 12h.

## Verificação

Sem test runner no repo (só `dev/build/preview/format`) - D15: não introduzir
framework em S1.

Automatizado:

- `npx tsc --noEmit`
- `pnpm format`
- `pnpm build`

Manual, no navegador (dev server já rodando em `$PORT`):

1. `trial_ends_at` futuro → painel abre, banner "termina em N dias"
2. SQL: `update restaurants set trial_ends_at = now() - interval '1 day' where slug = '...'`
   → recarregar → gate "período de teste terminou"; QR da mesa → "temporariamente
   indisponível"
3. Super admin marcar `Inadimplente` → gate "assinatura suspensa"
4. Super admin marcar `Ativo` → gate e banner somem; `/cardapio/<slug>` volta
5. Super admin marcar `Teste` → `trial_ends_at` vira `now()+7d` (conferir no SQL)
6. Básico: 15ª mesa cria; 16ª abre `PlanLimitModal` pelo botão
7. Segunda aba: criar a 16ª lá → abre o mesmo modal (não `alert`)
8. Profissional: 16ª+ criam direto
9. Excluir mesa sem histórico → some; com histórico → erro da FK; com pedido ativo → alerta
10. Super admin: badge "Teste · 7d", filtro "Vencido", faixa "Trials vencendo"
11. Banco **sem** migração 04 → painel continua abrindo (fail-open, item de Riscos)
12. `/app/config` com assinatura vencida → gate (não o formulário)

## Checklist de implementação

- [ ] `supabase/04_trial_assinatura.sql` (5 seções)
- [ ] `src/lib/subscription.ts`
- [ ] `src/SubscriptionGate.tsx`
- [ ] `src/PlanLimitModal.tsx`
- [ ] `src/lib/auth.ts` - `trial_ends_at` opcional no tipo/normalize/select da cadeia
      (sem default de `undefined` para `null`)
- [ ] `src/lib/realdata.ts` - apagar `MAX_ACTIVE_TABLES`, `SyncTablesResult`,
      `plan` no ctx de `syncTables`, `trialEndsAt` + cadeia de fallback no
      `fetchAdminRestaurants`, `trial_ends_at` (com retry sem a coluna) no
      `updateAdminRestaurantStatus`
- [ ] `src/App.tsx` - gate no `isPanelRoute` e no `isConfigRoute`, banner (só
      `trial`), `onPanelTables` tratando `code`, `plan` no `Cashier`
- [ ] `src/Operations.tsx` - botão "Nova mesa", link "Excluir", props do `Cashier`,
      badges/filtro/faixa do `SuperAdmin`
- [ ] `src/PublicSite.tsx` - copy nova do `!restaurant`
- [ ] `PUBLICACAO.md` - item da migração 04
- [ ] `tsc` + `format` + `build` + checklist manual

## Fora deste spec

Ver `anotação` (roadmap completo) e a decomposição em 7 sub-projetos acordada em
2026-10-02: S1 (este), S2 theme engine, S3 estúdio de QR, S4 cardápio programado +
estoque, S5 cross-sell, S6 NPS, S7 impressão térmica.
