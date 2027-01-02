# S6 - Pós-pedido: tela de obrigado + NPS no fechamento da comanda

Data: 2026-10-02
Status: **aprovado** (design em 3 blocos + correção do demo + self-review, 2026-10-02)
Roadmap: `anotação`, item 6 (NPS 1-5 no fechamento da comanda)
Fundação: `2026-10-02-roadmap-s1-s7.md` (T4, T6, T7)

## Objetivo

Redesenhar o momento em que a comanda é fechada: em vez de o cliente ser
lançado na tela de identificação **sem aviso**, ele vê uma tela de obrigado e
pode avaliar a experiência de 1 a 5 (NPS), com comentário opcional. Depois de
avaliar ou pular, aí sim a sessão termina e volta à identificação.

Hoje (`QrCustomer`, App.tsx): `guest.ordered && openOrders === 0` →
`setGuest(null)` → identificação direta. O único feedback pós-pedido existente é
o toast de 4 s do envio, que fica como está (T4 manda redesenhar só o **fecho**).

## Premissas sobre o estado do código

Conferido por leitura de código em 2026-10-02; reconfirmar na abertura da
implementação.

- [x] `submitOrder` (`Customer.tsx:211`): monta o `Order`, `onOrder(...)` sem
      `await` (prop é `(order) => void`), limpa carrinho, `setView("orders")` e
      toast de 4 s - **fora do escopo** (Moment A intacto)
- [x] `identified` é derivado da prop `name` (`Boolean(name.trim())`);
      `activeView = identified ? view : "identify"`; views internas de `view`:
      `"menu" | "orders" | "identify"`
- [x] Identificação persiste em `localStorage` via `useStoredState`
      (`mesa-guest-${restaurantKey}-${table}`), TTL 4 h (`GUEST_TTL_MS`), com
      flag `ordered`; o reset "sem aviso" está no efeito de
      `App.tsx:222-230`
- [x] `openOrders` conta todos os pedidos da mesa - no caminho real isso já é
      correto (o fetch vem filtrado por `received|preparing|ready` no servidor;
      `paid` nunca chega ao front e o tipo `Status` nem tem esse valor). **No
      demo não existe caminho algum de pagamento** (só `closeBill` do banco;
      demo grava em `mesa-demo-orders` local) → o gatilho nunca dispara; resolvido
      pelo botão demo de fechar conta (D6)
- [x] `createOrder` retorna `string | null`; erro vira `window.alert` no call
      site - não existe estado de sucesso estruturado
- [x] **Zero código de NPS/rating** no repo (grep `nps|rating|feedback|estrela`);
      fundação reserva `09_nps.sql` para este S
- [x] Banco hoje tem só as migrações `01`-`03` (04-08 são specs aprovados ainda
      não implementados); a ordem de implementação S1→S6 garante 04-08 antes
      deste arquivo
- [x] Padrões de UI: card da tela de identificação (grid arredondado, ícone com
      background accent, eyebrow, headline), `UnderConstruction` como referência
      de tela centralizada, classes `.btn-primary`, `.input-field`,
      `.eyebrow`, `.empty-state`; toast `z-[80]`
- [x] `accent` vem de `theme || "#1e4433"` (style inline) até o S2 - por a ordem
      S1→S6, na implementação os tokens do S2 já existem (T2)
- [x] Tabelas existentes: 11 (restaurants, restaurant_members,
      restaurant_tables, categories, products, product_extras, orders,
      order_items, order_item_extras, bills, profiles) - `nps_ratings` é a 12ª
- [x] Padrão de migração incremental: cabeçalho `-- ====`, idempotente,
      `drop policy if exists`, grants explícitos, rodapé `-- Fim do …`
- [x] Rodada de ordem: S1 → … → S6 (T4: pós-pedido é deste S; S5 não invadir)

## Escopo

### Entra

1. Migração `09_nps.sql` - tabela `nps_ratings`.
2. `QrCustomer`: `billClosed` no `Guest`, callbacks `onRate`/`onNpsDone`.
3. `Customer`: quarta view interna `thanks` (obrigado + NPS) + botão demo
   "Fechar conta" na comanda (prop opcional `onCloseBill`).
4. Call site do QR real grava a avaliação; call site do QR demo passa
   `onCloseBill` e omite `onRate`.
5. Item no `PUBLICACAO.md`.

### Fica de fora

- Moment A (toast do envio do pedido) - intocado (T4: só o fecho)
- Exibir média/NPS no painel (`Operations`) - leitura pronta via RLS, UI fica
  para depois
- Preview do painel (chamada direta de `Customer`, sem ciclo de vida de
  convidado) - mantém comportamento atual
- QR demo persistir avaliação (sem banco - no-op)
- Multi-tenant NPS público, relatórios, exportação
- Vitest (T6)

## Decisões

| # | Decisão | Racional |
|---|---|---|
| D1 | Gatilho = **fechamento da comanda** | [DECISÃO] usuário - T4 literal e roadmap ("NPS 1-5 no fechamento da comanda") |
| D2 | Persistir em **`09_nps.sql`** (tabela `nps_ratings`) | [DECISÃO] usuário - fundação já reserva o arquivo; exibir no painel fica depois |
| D3 | Conteúdo: obrigado + nota 1-5 + comentário opcional + Pular | [DECISÃO] usuário - contexto ("como foi") sem fricção |
| D4 | Após enviar/pular → **identificação** | [DECISÃO] usuário - fecha o arco do T4 com aviso |
| D5 | `Guest` ganha `billClosed`; em vez de `setGuest(null)` → `setGuest({...guest, billClosed: true})` | Transforma o "sem aviso" em momento desenhado, mantendo o nome e a persistência (reload não perde a tela) |
| D6 | **Botão demo "Fechar conta"** na comanda, via prop opcional `onCloseBill` | [DECISÃO] usuário (rodada de correção) - demo não tem pagamento; o botão só existe quando a prop é passada (QR real/preview não passam → invisível); click remove os pedidos locais da mesa → gatilho dispara |
| D7 | `activeView` com prioridade: `billClosed` → view `thanks` | Força a tela mesmo se o `view` estiver em `"menu"`/`"orders"` |
| D8 | `onRate` é **fire-and-forget** (best-effort) | Nota é estatística; UI nunca trava por rede/RLS |
| D9 | Grava só no call site do QR real (usa o `supabase` exportado de `lib/backend.ts`, no closure do `createOrder` que já tem `restaurant.id` e `publicTable`); demo no-op (`onRate` opcional) | Segue o padrão dos 3 call sites; nada de `realdata` novo |
| D10 | Micro-confirmação "Obrigado pelo feedback!" ~1,5 s antes de concluir; Pular é imediato | Fecha a interação com feedback; Pular respeita quem não quer avaliar |
| D11 | Ao limpar o convidado, `draftName` também é limpo (efeito no `name`) | Efeito colateral conhecido: sem isso o form de identificação volta pré-preenchido |
| D12 | TTL 4 h preservado | Expirar durante a tela → identificação direto (sem avaliar) - comportamento aceito |
| D13 | RLS: `insert` anon no padrão do `orders_insert` (mesa ativa do restaurante); `select` só membro | Cliente final grava sem auth; leitura fica pronta pro painel sem UI agora |
| D14 | Sem vitest | T6 |
| D15 | Moment A intocado | T4 delimita: só o fecho é redesenhado |

## Modelo de dados

### Migração `supabase/09_nps.sql`

Idempotente (estilo `03`), Dashboard → SQL Editor. Item novo no
`PUBLICACAO.md`. Depende só de tabelas do `01` (restaurants,
restaurant_tables); ordem de execução 04→09 conforme a fundação.

```sql
create table if not exists public.nps_ratings (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  table_id      uuid not null references public.restaurant_tables (id) on delete cascade,
  score         smallint not null check (score between 1 and 5),
  comment       text not null default '',
  guest_name    text not null default '',
  created_at    timestamptz not null default now()
);

create index if not exists idx_nps_restaurant_created
  on public.nps_ratings (restaurant_id, created_at desc);

alter table public.nps_ratings enable row level security;

drop policy if exists nps_insert on public.nps_ratings;
create policy nps_insert on public.nps_ratings
  for insert to anon, authenticated
  with check (exists (
    select 1 from public.restaurant_tables t
    where t.id = nps_ratings.table_id
      and t.restaurant_id = nps_ratings.restaurant_id
      and t.active = true
  ));

drop policy if exists nps_select on public.nps_ratings;
create policy nps_select on public.nps_ratings
  for select using (private.is_member (restaurant_id));

grant insert on public.nps_ratings to anon;
grant select, insert on public.nps_ratings to authenticated;
```

Sem trigger, sem função, sem RPC.

### Estado novo (front)

```ts
// App.tsx - QrCustomer
type Guest = { name: string; ordered: boolean; savedAt: number; billClosed?: boolean };

// transição (só a branch de fecho muda; o resto do efeito fica:
//   guardas !guest/ordersReady, ordered=true quando openOrders > 0)
if (guest.ordered && openOrders === 0) {
  if (!guest.billClosed) setGuest({ ...guest, billClosed: true });
  return;
}

// Customer.tsx - props novas
billClosed?: boolean;
onNpsDone: () => void;
onRate?: (r: { score: number; comment: string; guestName: string }) => void;
```

- `openOrders` continua contando todos os pedidos da mesa - correto no caminho
  real (fetch já vem filtrado); no demo o botão `onCloseBill` remove os pedidos
  locais e a conta zera
- `activeView = billClosed ? "thanks" : identified ? view : "identify"`
- Nova prop opcional `onCloseBill?: () => void` - a comanda renderiza um
  botão secundário **"Fechar conta (demo)"** só quando a prop existe
- Concluir (enviar ou pular): `onNpsDone()` → `setGuest(null)` no `QrCustomer` +
  `name` vira `""` → identificação; efeito no `name` limpa `draftName`

## Fluxo de estado

```
REAL:  Painel (Cashier) ── closeBill ──► pedidos paid
            │  (realtime / fetch deixa de trazer)
            ▼
DEMO:  Comanda ── botão "Fechar conta (demo)" ──► remove pedidos locais da mesa
            │
            ▼
QrCustomer: openOrders ── 0 e guest.ordered
        └─► guest.billClosed = true  (em vez de limpar - idempotente)
                ▼
Customer: activeView = "thanks"
        ├─ nota 1-5 + comentário ── Enviar ──► onRate (best-effort)
        │                                    └─► micro-confirmação 1,5 s
        └─ Pular ─────────────────────────────────────┐
                                                      ▼
                               onNpsDone() → setGuest(null) + draftName reset
                                                      ▼
                                            tela de identificação
```

## UI - view `thanks` (`Customer.tsx`)

- Quarta view interna, no mesmo padrão do card da identificação (grid
  arredondado `min-h-[550px]`, ícone quadrado com background `accent`, eyebrow
  colorida, headline grande); direita: imagem/gradiente como na identificação
- **Só tokens do S2** (T2): `--accent`, `--btn-radius`, `--card-*`,
  `--text`/`--muted`, `--font-*` - nenhuma hex fixa nova
- Conteúdo:
  - Ícone `Check` + eyebrow **"COMANDA FECHADA"** + headline
    **"Obrigado, {name}!"**
  - Texto: "Sua conta foi fechada. Como foi a sua experiência na mesa {table}?"
  - 5 botões numerados 1-5: `<button>` reais, `aria-label="Nota {n} de 5"`,
    `aria-pressed`, selecionado usa `accent`; legenda fixa embaixo
    (1 Péssimo … 5 Excelente)
  - `textarea` opcional "Quer contar mais? (opcional)" - `input-field`,
    `maxLength={300}`, label associada
  - `btn-primary` "Enviar avaliação" (desabilitado até haver nota) + link
    "Pular"
- Após **Enviar**: conteúdo vira micro-confirmação (check + "Obrigado pelo
  feedback!") por ~1,5 s → `onNpsDone()` (padrão de `setTimeout` do projeto)
- **Pular**: `onNpsDone()` imediato
- Falha do insert: `onRate` é `void`/fire-and-forget - a confirmação aparece
  igual; nenhum `alert` bloqueante
- Header comum continua (chip da mesa); barra de carrinho não renderiza nesta
  view (só na view menu)

## Erros e edge cases

| Caso | Comportamento |
|---|---|
| Insert falha (rede, RLS, migração 09 pendente) | Silencioso (best-effort); UI segue para confirmação → identificação; nota perdida é aceitável |
| Comanda fecha mas o convidado nunca pediu | `guest.ordered` só vira `true` se a comanda foi usada na sessão → sem tela de obrigado (verificação nº 5) |
| Convidado de mesa com pedido de outras pessoas | `ordered` é "comanda usada durante a sessão" (semântica atual mantida) → recebe a tela; aceito |
| TTL expira na tela de obrigado | `expired` → `setGuest(null)` → identificação direto, sem avaliar (D12) |
| Reload durante a tela | `guest.billClosed` persiste no `localStorage` → tela continua; concluir limpa a sessão (sem duplo envio) |
| Duplo toque em "Enviar" | Micro-confirmação troca o form imediatamente; segunda tentativa não existe; concluir limpa o guest |
| Nome pré-preenchido após concluir | Efeito no `name` zera `draftName` (D11) - corrige também o caminho do TTL |
| Demo (sem Supabase) | `onRate` omitido no call site → no-op; gatilho via botão "Fechar conta (demo)" (D6) |
| Botão demo clicado por convidado que não pediu | Remove pedidos locais da mesa, mas `guest.ordered` é falso → sem tela de obrigado (comportamento aceito no demo) |
| Preview do painel | Sem `QrCustomer`/guest → sem tela de obrigado; comportamento atual intacto |
| S5 ativo | Popup só existe no `addItem` (pré-pedido); nunca na view `thanks` (T4) |
| Pedidos nunca pagos | Tela nunca aparece (esperado - gatilho é o fecho) |
| Carrinho com itens não enviados quando a conta fecha | Tela de obrigado cobre o cardápio; o carrinho com itens não enviados persiste como hoje (comportamento pré-existente, não alterado por este S) |

## Riscos

1. **Interrupção sempre que a conta fecha** → "Pular" sempre visível, tela
   direta sem animação longa; TTL limita o tempo preso nela - verificação nº 1
2. **Insert falha silenciosamente** → por design (D8); item do `PUBLICACAO.md`
   cobre a migração - verificação nº 2
3. **Botão demo visível onde não devia** → a prop `onCloseBill` só é passada no
   call site do QR demo; real e preview não passam - verificação nº 7
4. **Dependência do S2** (tokens) e ordem S1→S6 → garantida pela sequência de
   ciclos

## Verificação

Automatizado (D14): `npx tsc --noEmit` + `pnpm format` + `pnpm build`.

Manual (dev server em `$PORT`):

1. Pedir, fechar a conta no painel → QR aberto mostra a tela de obrigado
   (substitui o "cai na identificação sem aviso")
2. Nota 1-5 + comentário → Enviar → micro-confirmação → identificação; linha
   aparece em `nps_ratings` (conferir no SQL)
3. Pular → identificação direto, sem gravação
4. Form de identificação volta **sem** nome pré-preenchido
5. Comanda fechada para mesa onde o convidado nunca pediu → nada muda
6. TTL de 4 h expira durante a tela → identificação direto (sem avaliar)
7. QR demo (`/mesa/N`) → botão "Fechar conta (demo)" na comanda dispara o
   obrigado + NPS; no QR real e no preview o botão não existe
8. Reload no meio da tela de obrigado → persiste e não duplica gravação
9. Preview do painel → comportamento atual intacto
10. Popup do S5 não aparece neste fluxo (T4)
11. `tsc` + `format` + `build` verdes

## Checklist de implementação

- [ ] `supabase/09_nps.sql` (tabela + índice + policies + grants)
- [ ] `PUBLICACAO.md` - item da migração 09
- [ ] `src/App.tsx` - tipo `Guest` com `billClosed`; transição
      `setGuest({...guest, billClosed: true})`; `onRate`/`onNpsDone` no
      `QrCustomer` e nos call sites (real: insert; demo: omitir `onRate` +
      passar `onCloseBill` que remove os pedidos locais da mesa)
- [ ] `src/Customer.tsx` - props novas (`billClosed`, `onNpsDone`, `onRate`,
      `onCloseBill`), `activeView` com prioridade, view `thanks` (form +
      micro-confirmação), botão demo na comanda, efeito que limpa `draftName`
      no `name`
- [ ] `tsc` + `format` + `build` + checklist manual

## Fora deste spec

Decisões compartilhadas: `2026-10-02-roadmap-s1-s7.md` (T4, T6, T7).
Próximo ciclo: **S7 - Impressão de comanda (ESC/POS)** - pesquisa decide se o
driver é viável (incerteza aberta da fundação).
