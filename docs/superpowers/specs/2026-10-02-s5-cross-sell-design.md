# S5 - Venda cruzada (cross-sell) no carrinho

Data: 2026-10-02
Status: **aprovado** (design em 3 blocos + self-review, 2026-10-02)
Roadmap: `anotação`, item 5 (Sugestão Inteligente de Venda Cruzada)
Fundação: `2026-10-02-roadmap-s1-s7.md` (T2, T3, T4, T6, T7)

## Objetivo

Quando o cliente adiciona um item ao carrinho, um pop-up discreto sugere até 3
acompanhamentos configurados pelo dono ("Que tal uma batata e uma limonada?").
Um toque adiciona direto - mais ticket médio sem garçom empurrando.

Hoje **não existe nenhum dado de relação entre produtos** (confirmado por grep em
`src/`, `supabase/` e `data.ts`) e o carrinho é estado local do `Customer`.

## Premissas sobre o estado do código

Conferido por leitura de código em 2026-10-02; reconfirmar na abertura da
implementação.

- [x] `addItem` no `Customer.tsx` tem **um único call site** (botão "Adicionar"
      do form do modal de extras); o chip "+ Adicionar" do card é decorativo
      (só abre o modal)
- [x] Carrinho = estado local `cart: OrderItem[]`; `OrderItem` tem
      `{ id, productId, name, price, quantity, extras, note, doneness? }`
- [x] Toast `notice` (estado + render) dá feedback "X adicionado ao carrinho" por
      3s; modal e drawer usam overlay `bg-[#10251b]/55` com `role="dialog"`
- [x] **Nenhuma** tabela/campo de relação entre produtos existe; roadmap prevê a
      migração `08_cross_sell.sql`
- [x] S1-S4 já implementados - este spec **depende** deles: tokens do `Customer`
      (S2/T2) e `isOpenNow`/`stockQty` (S4) existem e são usados nos filtros
- [x] `usePublicMenu` carrega restaurant/categorias/produtos/extras/mesas num
      único efeito versionado; `usePanelData` carrega produtos do painel com
      `productsVersion` - as sugestões entram **nesses mesmos efeitos**
- [x] **`saveProduct` do modal não fala com banco**: monta o array e chama
      `onProducts(next)` → `App.onPanelProducts` → `syncProducts` →
      `reloadProducts`. Id de produto novo é gerado **no cliente**
      (`crypto.randomUUID()`) e preservado no insert
- [x] `onProducts` tem 6 call sites no `Operations.tsx` (save ×2, toggles ×3,
      delete ×1) - só o save leva o payload de sugestões
- [x] `PublicMenu` (em `PublicSite`) é leitura, **sem carrinho**
- [x] Rodada de ordem: S1 → S2 → S3 → S4 → **S5** (a ordem garante T2 e os
      filtros de S4)

## Escopo

### Entra

1. Migração `08_cross_sell.sql` - tabela `product_suggestions`.
2. Fetch/save de sugestões (`realdata.ts`) + hooks (`usePublicMenu`,
   `usePanelData`).
3. Seção "Sugestões" no modal do produto (painel).
4. Pop-up discreto no `Customer` (gatilho: `addItem`) + preview no painel.
5. Pares demo no `data.ts`.

### Fica de fora

- Popup no `PublicMenu` (sem carrinho) e pós-pedido (T4: momento é do S6)
- Sugestão automática/frequência de compra (é configuração manual do dono)
- Sugestão por categoria (rejeitada no ciclo)
- Matriz/relatório de conversão de cross-sell
- Realtime de `suggestions` (fetch na carga - D10)
- Guarda de servidor contra par entre restaurantes (filtro é do front - edge
  case documentado)
- Vitest (T6)

## Decisões

| # | Decisão | Racional |
|---|---|---|
| D1 | Tabela `product_suggestions` com FKs `on delete cascade` nas duas pontas | Apagou produto, par some sozinho; `unique` impede duplicata; `check` impede auto-sugestão |
| D2 | `select` pública (anon), escrita só membro | Pares derivam de produtos já públicos; nenhuma informação sensível |
| D3 | Relação **por produto** (multi-select no modal) | [DECISÃO] usuário - preciso ("Hambúrguer → Batata + Limonada") |
| D4 | Popup abre **ao adicionar** (fim do `addItem`) | [DECISÃO] usuário - literal da roadmap; cliente em fluxo de escolha |
| D5 | Tocar na sugestão **adiciona direto** | [DECISÃO] usuário - "discreto" como a roadmap pede |
| D6 | Configuração **no modal do produto** | [DECISÃO] usuário - sem tela nova |
| D7 | Popup **substitui** o toast quando abre | Evita sobreposição de z-index (toast z-[80] vs sheet); o título do popup já confirma o add |
| D8 | Dismiss registra a **origem num Set da sessão** (ref) | Mesma origem não reabre - anti-fadiga; outra origem continua podendo |
| D9 | Máx. 3 por popup, ordem `position`, filtrado por existir/`available`/`isOpenNow`/`stockQty ≠ 0`/não estar no carrinho | Só sugere o que dá pra pedir agora |
| D10 | Fetch na carga (`usePublicMenu`/`usePanelData`), **sem realtime** | Relação muda raramente; edit vale na próxima visita - custo zero de canal |
| D11 | `PublicMenu` fora do escopo | Sem carrinho não há onde agir |
| D12 | UI nova usa **só tokens do S2** | Contrato T2 da fundação - nenhuma hex fixa nova |
| D13 | Pares demo em `data.ts` (`p1→p4,p5`; `p3→p4`) | Demo `casa-do-patio` mostra a feature sem banco |
| D14 | Sem vitest | T6 |
| D15 | Save das sugestões via **2º parâmetro opcional** de `onProducts`, processado em `onPanelProducts` só após sync OK | Segue o fluxo real do produto (6 call sites - só o save passa o payload); ordena produto→pares para a FK; sem caminho paralelo de escrita |

## Modelo de dados

### Migração `supabase/08_cross_sell.sql`

Idempotente (estilo `02`/`03`), Dashboard → SQL Editor. Item novo no
`PUBLICACAO.md`.

```sql
create table if not exists public.product_suggestions (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  product_id    uuid not null references public.products (id) on delete cascade,
  suggested_id  uuid not null references public.products (id) on delete cascade,
  position      int  not null default 0,
  created_at    timestamptz not null default now(),
  constraint product_suggestions_unique unique (product_id, suggested_id),
  constraint product_suggestions_no_self check (product_id <> suggested_id)
);

create index if not exists idx_suggestions_product
  on public.product_suggestions (product_id, position);

alter table public.product_suggestions enable row level security;

drop policy if exists suggestions_select on public.product_suggestions;
create policy suggestions_select on public.product_suggestions
  for select using (true);

drop policy if exists suggestions_write on public.product_suggestions;
create policy suggestions_write on public.product_suggestions
  for all using (private.is_member (restaurant_id))
  with check (private.is_member (restaurant_id));

grant select on public.product_suggestions to anon;
grant select, insert, update, delete on public.product_suggestions to authenticated;
```

Sem trigger, sem função, sem RPC - só DDL + policy.

### Tipos e persistência (front)

```ts
// data.ts
export type ProductSuggestion = {
  productId: string;
  suggestedId: string;
  position: number;
};
// consumido como: suggestions: Record<string, string[]>  (origem → ids em ordem)
```

- `fetchSuggestions(restaurantId)` → `ProductSuggestion[]` (select de colunas
  simples, `.order("position")`)
- `saveProductSuggestions({ restaurantId, productId, ids })` → `delete` de todas
  as linhas do `productId` + `insert` das novas (com `position` = índice) -
  poucas linhas, sem diff

**Wiring do save (segue o fluxo real do produto, sem caminho paralelo):**

1. `saveProduct` (Operations) monta o array e chama
   `onProducts(next, { productId, ids })` - **segundo parâmetro opcional**; os
   outros 5 call sites de `onProducts` (toggles, delete) continuam sem ele
2. `App.onPanelProducts(next, edit?)`: `await syncProducts(...)` → se
   **sem erro** e com `edit` → `await saveProductSuggestions(...)` →
   `notify` de cada etapa → `panel.reloadProducts()`
3. Ordenação garantida: só grava pares depois do insert do produto (FK seguro
   para produto novo, cujo id já nasce no cliente)

**Onde busca (sem função de reload nova):**

- `usePublicMenu`: `fetchSuggestions` **no mesmo efeito** versionado do cardápio
  (QR real + demo reusam o `reload` existente)
- `usePanelData`: `fetchSuggestions` no efeito de `productsVersion` - após o
  save, o `reloadProducts()` de sempre já traz os pares atualizados
- Sem realtime (D10) - edits valem na próxima carga
- Normalização na leitura: linha com `suggested_id` que não existe mais na lista
  de produtos do cliente é ignorada (defesa extra além do cascade)
- Produtos demo: pares em `data.ts` usando os ids de `initialProducts`
  (`p1` Burger da Casa → `p4` Limonada + `p5` Brownie; `p3` Crispy Chicken →
  `p4` Limonada), consumidos pelo QR demo e pelo preview

## Painel - seção "Sugestões" no modal do produto

- Nova seção após "Vendas agendadas" (S4), mesmo padrão de rótulo/hint
- Lista de checkboxs dos **outros** produtos do restaurante, agrupados/ordenados
  por categoria, com campo de busca por nome (padrão de input do projeto)
- Estado local do modal: `suggestedIds: string[]` (pré-preenchido do
  `suggestions[productId]` ao abrir)
- `Manager` ganha a prop `suggestions` (App passa `panel.suggestions`) e o
  `saveProduct` envia `{ productId, ids }` como 2º argumento de `onProducts`
  (D15) - id de produto novo já existe no cliente, então os
  pares usam o mesmo id
- Salva junto do `saveProduct`; produto **novo** grava os pares logo após o
  insert (mesma sequência, dentro de `onPanelProducts`)
- Hint: "Aparece como pop-up discreto quando o cliente adiciona este item"

## Cliente - pop-up discreto (`Customer.tsx`)

### Gatilho

No fim do `addItem` (após `setSelected(null)`):

1. Calcula as sugestões de `selected.productId` com o filtro de D9
2. Houvendo válido → `setSuggestionSource(selected)` abre o popup e **pula** o
   `setNotice` (D7); sem válido → `setNotice` de hoje (comportamento atual)

### Formato

- Bottom-sheet no padrão dos modais existentes (overlay `bg-[#10251b]/55`,
  painel arredondado embaixo, `role="dialog" aria-label="Sugestões"`)
- **Só tokens do S2** (D12): `--accent` no botão "+", `--btn-radius`,
  `--card-border`/`--card-bg`, `--text`/`--muted`, `--font-menu`
- Conteúdo:
  - Título: **"{Nome} foi adicionado - que tal acompanhar?"**
  - Até 3 linhas: thumb (`product.image`), nome, preço (`money`), botão "+"
  - Rodapé: botão "Agora não" (padrão secundário)

### Interações

| Ação | Resultado |
|---|---|
| Tocar "+" | Adiciona direto: `{ quantity: 1, extras: [], note: "", doneness: category === "Lanches" ? "Ao ponto" : undefined }`; linha vira **"✓ No carrinho"** desabilitada; **sem toast** durante a sessão do popup; badge da barra do carrinho (atrás do overlay) atualiza |
| "Agora não" / backdrop | Fecha e registra `sourceId` no `dismissedSources` (ref `Set<string>`) - mesma origem não reabre na sessão |
| Abrir outro produto e adicionar | Popup de nova origem abre normal (se não foi dismissada) |
| Tudo já no carrinho / sem sugestões válidas | Popup não abre; só o toast |

### Filtro (fonte única, aplicado na hora de abrir)

```
suggestions[sourceId]
  → ids existentes em products
  → product.available
  → isOpenNow(product.windows)          // S4
  → product.stockQty !== 0              // S4
  → !cart.some(item => item.productId === id)
  → slice(0, 3)                         // ordem = position
```

### Preview no painel

O `Customer` renderizado no preview do painel recebe `suggestions` do
`usePanelData` - mesmo componente, mesma regra, sem código duplicado.

## Fluxo de dados

```
Painel (modal) ── saveProduct ──► onProducts(next, {productId, ids})
                                      │  (App.onPanelProducts)
                                      ├─► syncProducts (products, id do cliente)
                                      └─► saveProductSuggestions (delete+insert)  [só se sync OK]
                                              └─► reloadProducts (puxa pares junto)

usePublicMenu / usePanelData ── fetchSuggestions ──► Record<string, string[]>
        │
        ▼
Customer: addItem ── filtro (available/janela/estoque/carrinho) ──► popup
             └─ toque "+" ──► cart (mesmo OrderItem de sempre)

Exclusão de produto ── syncProducts delete ── cascade ──► pares somem no banco
```

## Erros e edge cases

| Caso | Comportamento |
|---|---|
| Sugestão apagada no painel durante sessão aberta | cascade some do banco; no front o id não existe em `products` → filtro ignora |
| Par apontando para produto de outro restaurante (request adulterado) | front só lista produtos do próprio restaurante; dado ruim só piora a própria UX - sem vazamento (D2 mantém select público de pares, que não expõe nada além de ids) |
| Sugestão esgota entre lista e toque | mesmo do S4: insert falha, alert existente, estoque nunca negativo |
| Origem dismissada → dono reconfigura sugestões | Set é da sessão (ref), vale até recarregar a página |
| Popup aberto e cliente clica em outro card | overlay bloqueia (padrão dos modais) |
| `syncProducts` falha no save | pares **não** são gravados (só roda se sync OK) - cliente vê o erro do sync; pares antigos do produto permanecem |
| Produto novo no save | id gerado no cliente (`crypto.randomUUID()`) → par usa o mesmo id; insert do produto precede o dos pares |
| Demo sem banco | QR demo não lê banco - pares do `data.ts`; preview do painel usa o fetch (fica vazio sem banco) |
| S5 rodando antes do S2/S4 | fora de ordem: tokens e filtros não existem - a ordem S1→S5 é pré-condição (premissa) |

## Riscos

1. **Popup insistente** → máx. 3, dismiss por origem/sessão, gatilho só em
   `addItem`, nunca pós-pedido (T4) - verificação nº 4
2. **Dados obsoletos** → cascade + filtro na hora de abrir (D9)
3. **Dependência do S2** (tokens) e do **S4** (filtros) → ordem de implementação
   garante; se algum ciclo falhar, este não abre
4. **`delete + insert` a cada save** → apaga e recria pares do produto; perda de
   histórico de `created_at` (irrelevante) e escrita extra só do produto salvo

## Verificação

Automatizado (D14): `npx tsc --noEmit` + `pnpm format` + `pnpm build`.

Manual (dev server em `$PORT`):

1. Configurar sugestões no modal → persiste (SQL); reabrir → pré-preenchido
2. Adicionar produto com pares → popup abre no lugar do toast, máx. 3 itens
3. Tocar "+" → item entra no carrinho (badge da barra sobe), linha vira
   "✓ No carrinho"
4. "Agora não" → mesma origem não reabre na sessão; produto de outra origem
   reabre
5. Sugestão já no carrinho → fora do popup
6. Sugestão pausada / estoque 0 / fora de janela (S4) → fora do popup
7. Produto sem sugestões → só o toast de hoje
8. Excluir produto sugerido no painel → par some do popup (cascade)
9. Demo `casa-do-patio` → pares demo funcionam
10. Popup com tema customizado do S2 → herda fonte/cor pelos tokens (nenhuma
    hex fixa nova)
11. `tsc` + `format` + `build` verdes

## Checklist de implementação

- [ ] `supabase/08_cross_sell.sql` (tabela + índices + policies + grants)
- [ ] `PUBLICACAO.md` - item da migração 08
- [ ] `src/data.ts` - `ProductSuggestion`, pares demo (`p1→p4,p5`; `p3→p4`)
- [ ] `src/lib/realdata.ts` - `fetchSuggestions`, `saveProductSuggestions`
- [ ] `src/lib/hooks.ts` - `usePublicMenu` e `usePanelData` carregam sugestões
      (nos mesmos efeitos de produtos)
- [ ] `src/Operations.tsx` - seção "Sugestões" no modal + `suggestions` no
      `Manager` + `saveProduct` passa `{ productId, ids }` em `onProducts`
- [ ] `src/App.tsx` - `onPanelProducts` com 2º parâmetro opcional (grava pares
      só após sync OK) + repassar `suggestions` nos call sites: `QrCustomer`
      demo (produtos locais → pares `data.ts`), `QrCustomer` real
      (`menu.suggestions`), preview do painel (`panel.suggestions`) - e a prop
      `suggestions` **dentro** do wrapper `QrCustomer`
- [ ] `src/Customer.tsx` - filtro, popup (tokens S2), add direto, dismissed set
- [ ] `tsc` + `format` + `build` + checklist manual

## Fora deste spec

Decisões compartilhadas: `2026-10-02-roadmap-s1-s7.md` (T2, T3, T4, T6, T7).
Próximo ciclo: **S6 - Pós-pedido: obrigado + NPS**.
