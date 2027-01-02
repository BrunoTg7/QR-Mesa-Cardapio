# S4 - Estoque dinâmico (baixa automática) + Cardápio programado

Data: 2026-10-02
Status: **aprovado pelo usuário (2026-10-02)** - pronto para implementação
Roadmap: `anotação`, itens 3 (Estoque Dinâmica) e 4 (Cardápio Programado)
Fundação: `2026-10-02-roadmap-s1-s7.md` (T3, T6, T7)

## Objetivo

Duas capacidades do gerente no mesmo ciclo:

1. **Estoque**: o dono define quantas unidades tem; cada pedido baixa a
   quantidade pedida; ao zerar, o produto aparece como **Esgotado** no cardápio
   do cliente (botão desabilitado) e no painel.
2. **Cardápio programado**: o dono define janelas (dias + hora início/fim) por
   produto; fora da janela o produto **some** do cardápio do cliente - sem
   edição manual todo dia.

Hoje não existe nada disso: `available` é um booleano de pausa, `hours` é texto
livre só de exibição, e nenhum código compara data/hora.

## Premissas sobre o estado do código

Conferir **na abertura do ciclo de implementação**.

- [ ] `Product` (`src/data.ts`) = `{ id, name, description, price, category,
      image, popular?, available }` - sem estoque nem janelas
- [ ] Coluna `products.available boolean not null default true` é o **único**
      estado; RLS pública (`products_select`) esconde `available = false` do anon
- [ ] `createOrder` (`src/lib/realdata.ts`) faz **3 inserts sequenciais sem
      transação** (orders → order_items → extras); não existe RPC nem trigger
- [ ] `order_items.quantity int not null check (quantity >= 1)` e
      `product_id uuid ... on delete set null` (produto apagado zera a FK)
- [ ] Nenhum fluxo deleta ou edita `order_items` (só muda status do pedido)
- [ ] Filtros de visibilidade do cliente: `Customer.tsx` (`product.available &&`),
      `PublicSite.tsx` (`visible` + categorias derivadas) e preview do
      `MenuStudio` (`products.filter(p => p.available)`)
- [ ] `restaurants.hours` é `text` de display, sem qualquer comparação de horário
      em `src/` (nenhum `getHours`/`getDay` de negócio)
- [ ] Realtime de `products` já inscrito nos hooks do cliente e do painel
- [ ] Select de produtos é a constante inline em `fetchProducts` (join
      `category:categories(name)`); `syncProducts` monta payload/diff
- [ ] S1-S3 já implementados - S4 não toca neles (sem colisão conhecida: S4
      mexe em `Operations.tsx` só na aba `products`/modal, S2 no `index.css`,
      S3 na aba `qr`)

## Escopo

### Entra

1. Migração `07_produto_estoque_horario.sql`: 2 colunas + trigger de baixa.
2. Tipo `Product` com `stockQty`/`windows` + helper `src/lib/schedule.ts`.
3. UI no modal de produto (Estoque + Vendas agendadas), coluna e badges na
   tabela do painel.
4. Regras de visibilidade nas 3 telas de cliente (QR, público, preview).
5. Badge "Esgotado" (estoque 0, produto visível) e "Últimas N" (≤ 5).

### Fica de fora

- Repor estoque com botão rápido (reposição = editar o produto)
- Trigger de DELETE/UPDATE de `order_items` (não existe esse fluxo - D5)
- Restaurar estoque ao cancelar pedido (não existe cancelamento com devolução)
- Agendamento por categoria ou do restaurante (só produto - D7)
- Fuso horário configurável por restaurante (relógio local - D10)
- RPC transacional de pedido (o formato de 3 inserts segue - D4)
- Filtro de horário na RLS, ou gating de "restaurante fechado"
- Estoque em produtos demo (sem campos → null)
- Vitest (T6)

## Decisões

| # | Decisão | Racional |
|---|---|---|
| D1 | `stock_qty int null` - `null` = sem controle | 90% dos produtos não precisam de estoque; zero migração de dado e o form nasce vazio |
| D2 | `schedule jsonb` = array de janelas; `null`/`[]` = sempre à venda | [DECISÃO] usuário: múltiplas janelas (ex.: 11h-15h **e** 18h-21h) |
| D3 | Baixa **por quantidade** (`- NEW.quantity`) | [DECISÃO] usuário - correto para o pedido real; literal da roadmap ("1 unidade") ignorado por ser enganoso |
| D4 | Trigger `SECURITY DEFINER` em `AFTER INSERT ON order_items` | [DECISÃO] usuário - baixa atômica com lock de linha, cobre QR e painel, **zero mudança no front** do caminho de pedido; RPC transacional rejeitada por tocar caminho crítico |
| D5 | Sem trigger de DELETE/UPDATE de item | Não existe fluxo que deleta/edite `order_items` hoje; se nascer, precisa do trigger par (risco documentado) |
| D6 | RLS inalterada; estoque/janela filtrados no front | Mesmo modelo do `available` (anon recebe as linhas, membro vê tudo); evita policy nova |
| D7 | Agendamento **por produto** | [DECISÃO] usuário |
| D8 | Janela cruza meia-noite quando `to < from` (17h→02h) | Bares/boates; custo de cálculo baixo |
| D9 | Estoque 0 → produto **aparece** com badge "Esgotado" + botão desabilitado | [DECISÃO] usuário, literal da roadmap ("fica marcado como Esgotado") - cliente vê que existia |
| D10 | Fuso = relógio **local do cliente** | Cliente está no restaurante; sem coluna de timezone |
| D11 | Badge discreta "Últimas N" quando `0 < stockQty <= 5` | [DECISÃO] aprovada no Bloco 2 - gatilho de escassez sutil |
| D12 | Janela fechada → produto **esconde**; chips de categoria derivam dos visíveis | "Programado" = não existe agora; `PublicSite` já deriva assim, `Customer` passa a derivar igual |
| D13 | Contagem "X disponíveis agora" do painel inalterada | Badge de status já comunica o resto; evitar regra surpresa no stat |
| D14 | Sem vitest | T6 da fundação |

## Modelo de dados

### Migração `supabase/07_produto_estoque_horario.sql`

Idempotente (estilo `02`/`03`), rodar no Dashboard → SQL Editor. Item novo no
`PUBLICACAO.md`.

```sql
-- 1. Colunas
alter table public.products add column if not exists stock_qty int
  check (stock_qty is null or stock_qty >= 0);
alter table public.products add column if not exists schedule jsonb;

-- 2. Trigger de baixa (por quantidade, com lock e guarda contra negativo)
create or replace function private.decrement_stock()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  controlled boolean;
begin
  if NEW.product_id is null then
    return NEW;               -- produto apagado: FK set null, sem baixa
  end if;

  update public.products
     set stock_qty = stock_qty - NEW.quantity
   where id = NEW.product_id
     and stock_qty is not null
     and stock_qty >= NEW.quantity;

  if found then
    return NEW;
  end if;

  select stock_qty is not null into controlled
    from public.products where id = NEW.product_id;
  if controlled then
    raise exception 'Estoque insuficiente'
      using errcode = 'P0001';
  end if;
  return NEW;                  -- sem controle de estoque (null): segue
end;
$$;

drop trigger if exists trg_decrement_stock on public.order_items;
create trigger trg_decrement_stock
after insert on public.order_items
for each row execute function private.decrement_stock();

grant execute on function private.decrement_stock() to anon, authenticated;
```

Comportamento do trigger:

- Baixa por `NEW.quantity`, só com `stock_qty is not null` e `>= quantity`
  (UPDATE condicional = lock de linha + **estoque nunca negativo**)
- Estoque insuficiente → `RAISE` → a transação **do insert de `order_items`**
  falha → `createOrder` propaga o erro → `window.alert` já existente no App
- `product_id null` (produto deletado com item no histórico) → não faz nada
- Dois pedidos concorrentes na última unidade: o segundo bloqueia no UPDATE e
  falha ao reavaliar a condição - serializado pelo lock
- **Sem restore**: não existe delete/update de `order_items` hoje; se nascer no
  futuro, este spec é a referência para o trigger par (D5)
- Limite conhecido pré-existente: como `createOrder` são 3 requests HTTP
  separados, um erro no insert de itens **não desfaz** a linha de `orders` já
  criada (comportamento atual de qualquer falha; fora do escopo do S4)

### Shape do front

```ts
// src/data.ts
export type ProductWindow = {
  days: number[];      // 0 = Dom … 6 = Sáb, sempre 1..7 itens, ordenados
  from: string;        // "HH:MM"
  to: string;          // "HH:MM"; to < from = cruza meia-noite
};

export type Product = {
  // … campos atuais …
  stockQty: number | null;     // null = sem controle; 0 = esgotado
  windows: ProductWindow[];    // [] = sempre à venda
};
```

- Select de produtos ganha `stock_qty, schedule`
- `normalizeProduct`/mapeamento: `stockQty` aceita só `int >= 0` (senão `null`);
  `windows` passa por `normalizeWindows` (whitelist campo a campo, nunca lança)
- `syncProducts`: payload ganha `stock_qty` e `schedule`; diff detecta mudança
  dos dois (mesmo padrão de `available`)
- Form do painel nasce com `stockQty: null`, `windows: []`; `saveProduct`
  inclui os dois no payload **também na criação** (o literal novo produto ganha
  os campos junto do `available: true`)
- `stockQty`/`windows` são **obrigatórios** no tipo `Product` → os 6 produtos
  demo de `data.ts` ganham `stockQty: null, windows: []` explicitamente
  (comportamento idêntico ao de hoje; o normalizador cobre só linhas do banco)

## `src/lib/schedule.ts` (novo)

Helper puro, sem React:

```ts
export function normalizeWindows(raw: unknown): ProductWindow[];
export function isOpenNow(windows: ProductWindow[], now?: Date): boolean;
export function windowLabel(w: ProductWindow): string;   // "Seg–Sex · 11:00–15:00"
```

- `normalizeWindows`: descarta janela inválida (dias vazios/fora de 0-6,
  `HH:MM` malformado), deduplica dias, ordena; `null`/`[]` → `[]`
- `isOpenNow(windows, now)`:
  - `[]` → `true` (sem agendamento = sempre)
  - senão: para cada janela, `days` contém `now.getDay()` e
    `from <= now <= to` no **relógio local**; com `to < from` (D8), a janela
    vale também se o dia anterior estava nos `days` e a hora atual é `< to`
  - qualquer janela aberta → `true`
- `windowLabel` renderiza os dias compactamente ("Todos", "Seg–Sex", "Sáb e Dom")
  para o badge do painel e o hint do modal

## Painel (`Operations.tsx` - aba products + modal)

### Modal de produto (2 seções novas, mesmo padrão dos campos existentes)

1. **Estoque**
   - Checkbox "Controlar estoque" (marcado ⇔ `stockQty !== null`)
   - Campo numérico (`type="number"`, min 0, step 1) habilitado só quando
     marcado → grava `stockQty`; desmarcado → `null`
   - Hint: "Zerar o estoque deixa o produto como Esgotado no cardápio"
2. **Vendas agendadas**
   - Toggle "Disponibilizar em horários específicos" (ligado ⇔ `windows.length`)
   - Lista de janelas: por linha - chips Seg…Dom (mínimo 1 dia), `input
     type="time"` início e fim, botão remover (ícone)
   - Botão "+ Adicionar janela"
   - Validação no `saveProduct`: dias não vazios e horários preenchidos;
     formato `HH:MM` garantido pelo input; salvar normaliza (`normalizeWindows`)
   - Hint: "Fora das janelas o produto some do cardápio do cliente"

`form` do modal ganha `stockControl: boolean`, `stock: string`, `windows:
ProductWindow[]`; `saveProduct` monta `stockQty`/`windows` no payload (edição
não zera campos intocados - os campos novos vêm preenchidos do produto).

### Tabela de produtos

- Nova coluna **Estoque** (depois de Status): `—` (sem controle) · número ·
  `0` com badge vermelho "Esgotado"
- Coluna Status (badges) vira **4 estados**, nesta precedência:
  1. `!available` → "Pausado"
  2. `stockQty === 0` → "Esgotado"
  3. `!isOpenNow(windows)` → "Fora de janela"
  4. senão → "Disponível"
- Estatística "X disponíveis agora": **inalterada** (D13)

## Cardápio do cliente - 3 telas, mesma regra

Ponto de aplicação = onde já está o filtro `available`:

| Tela | Onde | Regra |
|---|---|---|
| QR/mesa (`Customer`) | filtro `filtered` | esconde se `!isOpenNow(windows)`; mantém se `stockQty === 0` (renderiza Esgotado) |
| Público (`PublicSite`) | `visible` + categorias derivadas | idem - categorias são derivadas dos visíveis, então vaziam sozinhas |
| Preview (`MenuStudio`) | `available` do mock | idem |

Renderização do card (as 3 telas):

- `stockQty === 0` → chip "Esgotado" no card + botão de adicionar
  **desabilitado** (`disabled`), mesmo estilo dos estados desabilitados atuais
- `0 < stockQty <= 5` → badge discreta "Últimas {n}" (D11)
- Produto com janela fechada → **não renderiza** (D12)
- Filtro de busca continua por cima (comportamento atual preservado)

`addItem`/`submitOrder` **não** ganham guarda nova de estoque: o trigger é a
fonte de verdade (se esgotou entre a lista e o clique, o insert falha e o alert
existente aparece - sem estoque negativo).

**Chips de categoria do QR (`Customer`)**: hoje vêm de `["Todos", ...categories]`
(todas as categorias do restaurante, mesmo vazias). Para valer D12, passam a ser
**derivadas dos produtos visíveis** (mesmo critério do `PublicSite`) - categoria
sem nenhum produto visível some do chip. A derivação usa a lista já filtrada por
janela/disponibilidade, **antes** da seleção de categoria e da busca (senão o
próprio chip selecionado sumiria).

## Fluxo de dados

```
Painel (modal) ── saveProduct ── syncProducts ──► products.stock_qty / schedule
                                                        │  realtime (evento já inscrito)
                                                        ▼
Cliente (QR/público/preview): fetchProducts ── normalize ──► isOpenNow() esconde
                                                            stockQty 0 → Esgotado

Pedido: createOrder ── insert order_items ──► trigger decrement_stock
                                                ├─ baixa N unidades (lock)
                                                └─ insuficiente → RAISE → alert do App
```

## Erros e edge cases

| Caso | Comportamento |
|---|---|
| Produto demo sem campos | Os 6 literais de `data.ts` ganham `stockQty: null, windows: []` → comportamento de hoje |
| Linha no banco com jsonb inválido/lixo | `normalizeWindows` descarta janela a janela → nunca lança |
| Produto apagado com item no histórico (`product_id null`) | trigger não faz nada |
| Pedido do painel (comanda manual) | mesmo trigger - cobertura total (D4) |
| Estoque zera em corrida entre 2 mesas | lock de linha; segundo falha com alert; nunca negativo |
| Janela com 1 dia, `from > to` | dia de `from` vale de `from`→23:59 e 00:00→`to` |
| Relógio do celular errado/fuso errado | produto some ou aparece fora da janela - aceito (D10, cliente no restaurante) |
| Dono vê produto "sumido" | badge "Fora de janela" no painel + hint no modal |
| Estoque insuficiente no clique | insert falha → `alert` existente do fluxo de pedido; lista não reseta |
| Salvar edição de produto | campos novos vão no payload junto; campos não tocados mantêm valor (diff do `syncProducts`) |

## Riscos

1. **Produto some "sozinho"** (janela fechada) assusta o dono → badge "Fora de
   janela" + hint no modal; verificação manual nº 6
2. **Trigger sem restore** - se um futuro S6/S7 cancelar item, estoque não
   volta → risco aceito e documentado em D5; quem tocar em delete de item reler
   este spec
3. **Hora do cliente** governa a visibilidade → aceito (D10); janela de teste
   usa hora simulada (verificação nº 7)
4. **`createOrder` sem transação** (pré-existente) → falha de item deixa pedido
   sem itens; fora do escopo, mas o trigger **protege o estoque** mesmo assim

## Verificação

Automatizado (D14): `npx tsc --noEmit` + `pnpm format` + `pnpm build`.

Manual (dev server em `$PORT`, banco com migração 07):

1. Pedido com 2 unidades → `stock_qty` baixa **2** (conferir no SQL Editor)
2. Estoque insuficiente → insert falha → alert chega ao cliente; `stock_qty`
   nunca fica negativo
3. Estoque 0 → badge "Esgotado" + botão desabilitado no QR **e** no público
4. Realtime: baixa numa mesa → cardápio aberto em outro celular vira Esgotado
   sem recarregar
5. Janela fechada → produto some do QR, do público e dos chips de categoria
6. Janela aberta → aparece; painel com badge "Fora de janela" quando fechada
7. Janela 17h→02h (cruza meia-noite) → testada com hora simulada (override de
   `Date` no console ou janela temporária)
8. Badge "Últimas 3" só entre 1 e 5; "Últimas 5" sim, "Últimas 6" não
9. Modal: salvar estoque/agendamento persiste (SQL); editar **sem** mexer nos
   campos novos não os zera
10. Demo `casa-do-patio` → idêntico ao atual
11. Pedido criado pelo **painel** também dispara a baixa
12. `tsc` + `format` + `build` verdes

## Checklist de implementação

- [ ] `supabase/07_produto_estoque_horario.sql` (colunas + função + trigger)
- [ ] `PUBLICACAO.md` - item da migração 07
- [ ] `src/data.ts` - `ProductWindow`, `Product` com `stockQty`/`windows`,
      defaults dos produtos demo
- [ ] `src/lib/schedule.ts` - `normalizeWindows`, `isOpenNow`, `windowLabel`
- [ ] `src/lib/realdata.ts` - select/mapping de produtos, payload e diff do
      `syncProducts`
- [ ] `src/Operations.tsx` - modal (Estoque + Vendas agendadas), coluna
      Estoque, 4 badges
- [ ] `src/Customer.tsx` - filtro de janela, estados Esgotado/Últimas N e chips
      derivados dos produtos visíveis
- [ ] `src/PublicSite.tsx` - mesma regra em `visible`/categorias/estatística
      (estatística de contagem segue `available` - inalterada)
- [ ] `src/MenuStudio.tsx` - mesma regra no preview
- [ ] `tsc` + `format` + `build` + checklist manual

## Fora deste spec

Decisões compartilhadas: `2026-10-02-roadmap-s1-s7.md` (T3, T6, T7).
Próximo ciclo: **S5 - Cross-sell (venda cruzada)**.
