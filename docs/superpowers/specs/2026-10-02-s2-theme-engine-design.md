# S2 - Whitelabel Theme Engine (Customizador de Tema do Cardápio)

Data: 2026-10-02
Status: **implementado (2026-10-02)** - `tsc` + `format` + `build` passando
Roadmap: `anotação`, item 3. Fundação: `2026-10-02-roadmap-s1-s7.md` (decisões T1, T2, T6, T7)

> **Nota sobre migração 05:** A view `restaurants_public` é recriada de forma condicional. Se a coluna `trial_ends_at` existir (04 já rodou), inclui o predicado `trial_ends_at > now()`. Caso contrário, usa apenas `status in ('ativo', 'teste')` como no 03. A migração **não falha** se o 04 não tiver rodado - pode ser executada em qualquer ordem.

## Objetivo

Dar ao dono do restaurante controle real sobre a interface que o cliente final vê no
celular: fonte, fundo (cor + estampa), estilo dos botões, estilo dos cards e cor do
texto - com contraste garantido. Hoje "tema" é uma única cor (`theme_color`)
aplicada num punhado de pontos, e boa parte do `Customer` ignora até essa cor.

## Premissas sobre o estado do código

Conferir **na abertura do ciclo de implementação** - se alguma mudou, o spec precisa
de revisão antes do primeiro commit.

- [x] `src/lib/theme.ts` **não existe** (será criado)
- [x] O `Customer` recebe `theme?: string` (cor de destaque) e faz
      `const accent = theme || "#1e4433"` - será renomeado para `accent?: string`
- [x] Existem **dois** renderizadores de cardápio: o `Customer` e o `PublicMenu`
      dentro de `PublicSite`. Ambos precisam dos tokens
- [x] `.btn-primary` é definido em `src/index.css` **fora** de `@layer`, com
      `background: #204a34` e `border-radius: 11px`, e é usado por todo o app
      (painel, `MfaGate`, `Settings`, landing) - por isso o escopo `.menu`
- [x] `MenuStudio` tem o cartão "Aparência do cardápio" com `PALETTE` de 8 cores,
      `ImageField` de logo/banner, prévia mockada com estilos inline, e botão
      "Salvar aparência"
- [x] `restaurants_public` **não** expõe `theme` ainda
- [x] `updateRestaurantBrand` aceita `themeColor?: string` e faz update parcial
- [x] S1 já foi implementado (gate de assinatura, `subscription.ts`) e **não** deve
      ser afetado - ele usa `theme_color` indiretamente pela identificação
- [x] Existe cadeia de fallback de 3 níveis em `fetchMembership`/
      `fetchPublicRestaurant` (BRAND → LEGACY → RESTAURANT), com comentário citando
      as migrações 02 e 03 - `theme` vai no tier BRAND para herdar a mesma
      tolerância

## Escopo

### Entra

1. Coluna `restaurants.theme jsonb` com as 5 áreas de customização da roadmap
   (font, bg, button + buttonText, card, text - 6 chaves no JSON).
2. Helper de tema (`src/lib/theme.ts`): normalização, CSS vars, contraste, fontes.
3. Escopo CSS `.menu` com design tokens - sem regredir o resto do app.
4. Refatoração dos **elementos principais** do cardápio para tokens.
5. Ampliação do cartão "Aparência do cardápio" no `MenuStudio` com 5 sub-seções.
6. Pré-visualização fiel (WYSIWYG) usando as classes reais.
7. Carregamento seletivo de fonte (só a escolhida, só no cardápio).
8. `TablePicker` no tema, junto com o cardápio (D13).

### Fica de fora

- Trocar `theme_color` por jsonb (decisão do usuário: coluna fica)
- Badges de status, toast, lime `#c8f179`, chip "Mais pedido" (escopo
  "elementos principais" escolhido - ver [DECISÃO] 1)
- Nova seção/aba no painel (foi escolhido ampliar o cartão existente)
- Fontes self-hosted, 3 selects independentes de tipografia (H1/H2/corpo)
- Estampas como imagens no bucket
- Qualquer mudança no painel/administração

## Decisões

| # | Decisão | Racional |
|---|---|---|
| D1 | `theme_color` **continua** como coluna e como fonte da cor de destaque | ~15 consumidores estabilizados, incluindo o S1; a "cor dos botões" da roadmap é exatamente ela. Duplicar a informação criaria 2 fontes de verdade |
| D2 | `theme jsonb` guarda só o que é **novo**: font, bg, buttonStyle, buttonText, card, text | Escopo mínimo, sem tocar no que funciona |
| D3 | `theme = null` → **pixel idêntico ao de hoje** | Nenhum cardápio muda de aparência só por existir a coluna. Regressão zero |
| D4 | Escopo CSS `.menu` - `.btn-primary` só muda **dentro** do cardápio | `.btn-primary` é global e usado em todo o app; mexer nele direto reestilizaria o painel inteiro |
| D5 | Contraste por **luminância WCAG** com override manual | Automático atende 90% (roadmap: "garantir alto contraste"); override atende o avançado |
| D6 | Estampas em **CSS puro** (`repeating-linear-gradient`/`radial-gradient`) | Sem arquivos no bucket, leve em 4G, escala sem produzir arte |
| D7 | Fonte carregada por `<link>` **dentro do renderizador** | Cobre painel-preview, preview do `MenuStudio` e público com um ponto só; quem não customiza não baixa nada |
| D8 | Propriedade do `Customer` renomeada `theme` → `accent`, mais `style?: ThemeSettings` | São 4 call sites agora; depois do S5/S6 serão mais. Renomear cedo custa barato |
| D9 | Pré-visualização usa as **classes reais** dentro de `.menu` | WYSIWYG - senão o dono aprova uma coisa e vê outra |
| D10 | `--surface` derivado quando o fundo é escuro | Sem isso os cards ficam brancos chapados sobre fundo preto |
| D11 | Lime `#c8f179` **fica fixo** no cardápio | [DECISÃO] do usuário - assinatura da plataforma QR Mesa, não mencionado na roadmap |
| D12 | Sem vitest | T6 da fundação (herdado do S1/D15) |
| D13 | **`TablePicker` entra no S2** | [DECISÃO] do usuário na revisão do spec - é a primeira tela do fluxo do QR; deixá-la em DM Sans/Manrope ao lado de um cardápio customizado pareceria inconsistente. Custo baixo: `App.tsx` já a renderiza |

## Modelo de dados

### Migração `supabase/05_tema_cardapio.sql`

Idempotente, estilo `03`/`04`, rodar no Dashboard → SQL Editor.

**Sem dependência obrigatória do 04.** A view é recriada de forma condicional:
se a coluna `trial_ends_at` existir (04 já rodou), inclui o predicado de trial;
caso contrário, usa apenas `status in ('ativo', 'teste')` como no 03.
Pode rodar antes ou depois do 04 sem erro. Item no `PUBLICACAO.md`.

```sql
-- 1. Coluna
alter table public.restaurants add column if not exists theme jsonb;

-- 2. View pública - recriada condicionalmente
do $$
declare
  has_trial_ends_at boolean;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'restaurants'
      and column_name = 'trial_ends_at'
  ) into has_trial_ends_at;

  if has_trial_ends_at then
    execute $$
      create or replace view public.restaurants_public as
        select id, name, slug, city, logo_url, banner_url, theme_color, published,
               description, hours, address, phone, theme
        from public.restaurants
        where status = 'ativo'
           or (status = 'teste' and trial_ends_at > now());
    $$;
  else
    execute $$
      create or replace view public.restaurants_public as
        select id, name, slug, city, logo_url, banner_url, theme_color, published,
               description, hours, address, phone, theme
        from public.restaurants
        where status in ('ativo', 'teste');
    $$;
  end if;
end $$;

grant select on public.restaurants_public to anon;
grant select on public.restaurants_public to authenticated;
```

### Shape de `ThemeSettings`

```ts
type ThemeSettings = {
  font: "inter" | "montserrat" | "poppins" | "playfair" | null;  // null = DM Sans
  bg: { color: string; pattern: "listras" | "pontos" | "malha" | "grade" | null };
  buttonStyle: "pill" | "curved" | "square";   // default "curved" = 11px atual
  buttonText: { auto: boolean; color: string };
  card: "borderless" | "elevated" | "outlined"; // default "outlined" = hoje
  text: { auto: boolean; color: string };
};
```

**Normalização (`normalizeTheme`)** - devolve o objeto completo, preenchendo faltas
com o valor atual de hoje. Aceita entrada parcial/inválida do banco sem quebrar:

| Campo | Default | Equivalente visual de hoje |
|---|---|---|
| `font` | `null` | DM Sans (import do `index.css`) |
| `bg.color` | `#f8f8f5` | `:root { background: #f8f8f5 }` - o cardápio **herda** esse fundo hoje |
| `bg.pattern` | `null` | sem `background-image` |
| `buttonStyle` | `"curved"` | `border-radius: 11px` |
| `buttonText.auto` / `.color` | `true` / `#ffffff` | branco sobre `#204a34` |
| `card` | `"outlined"` | `border: 1px solid #e9ece6` + hover shadow |
| `text.auto` / `.color` | `true` / `#202a27` | `color: #202a27` do `:root` |

### Tipo `Restaurant` e select

- `Restaurant` ganha `theme: ThemeSettings`
- `theme` entra **só no tier de maior alcance** de cada cadeia de select:
  `PUBLIC_BRAND_FIELDS` (realdata) e `MEMBER_BRAND_FIELDS` (auth) - **nunca** em
  `PUBLIC_LEGACY_FIELDS`/`PUBLIC_RESTAURANT_FIELDS` nem nos equivalentes de membro.
  É essa colocação que ativa a degradação: com a migração 05 ausente, o select
  `BRAND` falha, a cadeia cai para o tier `LEGACY` (sem `theme`) e o resultado
  chega com `theme: undefined` - mesmo mecanismo de tolerância a migração atrasada
  que já cobre 02 e 03
- `normalizeRestaurant` chama `normalizeTheme(row.theme)` - `undefined` (select do
  tier legado, objeto demo montado em memória) e `null` (coluna existente e vazia)
  caem **ambos** no default, por definição de D3

### Escrita

`updateRestaurantBrand` ganha `theme?: ThemeSettings`, escrita em `payload.theme`
no mesmo update parcial dos demais campos. `MenuStudio.saveBrand` envia `themeColor`
(acento) **e** `theme` (estilo) juntos.

## `src/lib/theme.ts` (novo)

Módulo puro, sem dependência de React além do tipo `CSSProperties`. Exporta:

```ts
export type ThemeSettings = { ... };          // shape acima
export const DEFAULT_THEME: ThemeSettings;    // defaults da tabela
export function normalizeTheme(raw: unknown): ThemeSettings;
export function luminance(hex: string): number;      // WCAG relative luminance
export function contrastInk(bg: string): string;     // > 0.45 → "#16211c", senão "#ffffff"
export function mix(a: string, ratio: number, b: string): string;  // mistura em sRGB
export function themeVars(style: ThemeSettings, accent: string): CSSProperties;
export function fontLinkHref(style: ThemeSettings): string | null;  // null = não injeta
```

### CSS vars emitidas por `themeVars`

```
--font-menu      família escolhida (ou "DM Sans" quando font = null)
--font-heading   font ? <família escolhida> : "Manrope"
--accent         = theme_color (recebido por parâmetro, não do jsonb)
--btn-bg         = --accent
--btn-fg         = buttonText.auto ? contrastInk(accent) : buttonText.color
--btn-hover      derivado (ver abaixo)
--btn-active     mix(--btn-bg, 20% black)
--btn-radius     999px (pill) | 11px (curved) | 4px (square)
--card-border    outlined → #e9ece6 | elevated/borderless → transparent
--card-shadow    outlined → sombra de hover atual (só em :hover) | elevado → 0 10px 30px rgba(0,0,0,.12) (fixa) | sem borda → none
--card-bg        outlined/elevated → #ffffff | borderless → --surface
--surface        luminance(bg) < 0.35 ? mix(bg, 12% white) : #ffffff
--text           text.auto ? contrastInk(bg) : text.color
--muted          mix(--text, 55% --menu-bg)
--price          = --accent
--soft-bg        mix(--accent, 12% --surface)
--soft-fg        contrastInk(--soft-bg)
--menu-bg        bg.color
--menu-pattern   bg.pattern ? <background-image> : none
```

**Sem `color-mix` no CSS.** Todas as misturas são calculadas em JS dentro de
`themeVars`. Convenção da helper: `mix(a, r, b)` = cor `a` com `r%` da cor `b`
misturada nela - `mix(#204a34, 20%, #000000)` = 20% de preto sobre o verde. Não há
dependência de `color-mix` para quebrar em browser antigo (ver Riscos).

**`--btn-hover` segue a direção do estado atual, não uma fixa.** Hoje, com o verde
`#204a34`, o hover é `#346749` (**mais claro**) e o active é `#163c29` (mais escuro).
Regra derivada para valer em qualquer accent:

- `luminance(--btn-bg) < 0.45` (accent escuro) → `mix(--btn-bg, 14% white)`
- senão (accent claro) → `mix(--btn-bg, 12% black)`
- `--btn-active` → sempre `mix(--btn-bg, 20% black)`

Para o verde atual, `mix(#204a34, 14% white)` = `#415e4c`, próximo do `#346749` de
hoje - mesma intenção visual (destaque no hover), sem travar a fórmula num valor.

`--muted` e `--soft-bg` usam a mesma helper `mix(hexA, ratio, hexB)`, exportada de
`theme.ts` junto das demais.

### Estampas

| slug | Técnica |
|---|---|
| `listras` | `repeating-linear-gradient(45deg, transparent 0 12px, rgba(0,0,0,.04) 12px 24px)` |
| `pontos` | `radial-gradient(circle, rgba(0,0,0,.05) 1.5px, transparent 1.5px)` com `background-size: 18px 18px` |
| `malha` | duas `linear-gradient` (horizontal + vertical) com `background-size: 22px 22px` |
| `grade` | `linear-gradient` cruzada mais forte, `background-size: 34px 34px` |

Transparências fixas sobre `--menu-bg` - a estampa nunca compete com o texto.

### Fontes

`MENU_FONTS` mapeia slug → URL do Google Fonts (mesma forma da importação atual,
5 pesos):

| slug | família | pesos |
|---|---|---|
| `null` | DM Sans | (já está no `index.css`, não injeta link) |
| `inter` | Inter | 400;500;600;700;800 |
| `montserrat` | Montserrat | 400;500;600;700;800 |
| `poppins` | Poppins | 400;500;600;700;800 |
| `playfair` | Playfair Display | 400;500;600;700;800 |

`fontLinkHref` devolve `null` para `font: null`. O `<link rel="stylesheet">` é
renderizado **dentro** dos componentes (`Customer` e `PublicMenu`), o que cobre:
público, mesa, preview do painel e preview do `MenuStudio`.

## Escopo CSS `.menu`

Adicionado em `src/index.css` (mantendo `.btn-primary` global intacto, D4):

```css
.menu { /* todas as vars com os defaults da tabela, escritas por themeVars() */ }
.menu .btn-primary {
  border-radius: var(--btn-radius);
  background: var(--btn-bg);
  color: var(--btn-fg);
}
.menu .btn-primary:hover:not(:disabled) { background: var(--btn-hover); }
.menu .btn-primary:active:not(:disabled) { background: var(--btn-active); }
```

Hover/active vêm **calculados em JS** (`--btn-hover`/`--btn-active`), seguindo a
direção do estado atual (hover clareia accent escuro, active escurece) - ver seção
"CSS vars emitidas por `themeVars`". Nenhum `color-mix` é necessário.

`.menu` também carrega `font-family: var(--font-menu)` e `background: var(--menu-bg)
var(--menu-pattern)`.

**Títulos (`page-title`, `section-title`) usam `--font-heading`, não `--font-menu`.**
Hoje essas classes são globais (`index.css`): corpo em DM Sans, títulos em Manrope,
com `letter-spacing: -0.052em` e cores próprias (`#22362a`/`#25382c`). Se o override
dentro de `.menu` mandasse os títulos para `--font-menu`, o default (`font: null`)
mudaria Manrope → DM Sans e **violaria D3** (pixel idêntico). A regra é:

- `font: null` → `--font-heading: "Manrope"` (comportamento de hoje, intacto)
- fonte escolhida → `--font-heading: <família escolhida>` (fonte única por
  restaurante, decisão do usuário)

Só `font-family` é sobrescrita dentro de `.menu` - `letter-spacing`, tamanhos e
cores dos títulos continuam vindo das regras globais. As demais ocorrências dessas
classes (painel, `MenuStudio`, `Operations`, `Notifications`) ficam fora do escopo
`.menu` e **não mudam**.

## Refatoração do `Customer` - lista fechada

Entra no escopo "elementos principais" (levantado por grep, aprovado no Bloco 2):

| Elemento | Localização (por nome) | Vira |
|---|---|---|
| Botão "Entrar no Cardápio" | tela de identificação | `.btn-primary` já - ganha vars pelo escopo |
| "Adicionar" (modal) e "Enviar pedido" | funções do fluxo de pedido | `.btn-primary` já - idem |
| Chip "Adicionar" do card | `ProductCard` | `--soft-bg` / `--soft-fg`, hover = `--accent` |
| Card de produto, card de comanda, card lateral | `ProductCard` + 2 cards de conteúdo | `--card-border` / `--card-shadow` / `--card-bg` |
| Preço do produto | `ProductCard` | `var(--price)` (= accent) |
| Título/nome do produto, descrição, corpo | `ProductCard` e textos | `var(--text)` / `var(--muted)` |
| Página inteira | raiz do componente | `--menu-bg` + `--menu-pattern` + `--font-menu` |
| Chips de categoria, hero, barra do carrinho, identificação | já usam `accent` | **sem mudança** |

**Fica de fora** (D11 + escopo escolhido):

- Badges de status (`Aguardando`/`Em preparo`/`Pronto`) - cores fixas por significado
- Toast de confirmação (`#244a35`)
- Lime `#c8f179` - barra do carrinho, total, nome na hero, badge do carrinho
  [DECISÃO] 1: mantido como assinatura da plataforma
- Chip "Mais pedido", ícones, checkboxes

## `MenuStudio` - cartão ampliado

Estado local (D8):

```ts
const [accent, setAccent] = useState(restaurant.theme_color || "#1e4433");  // era `theme`
const [style, setStyle] = useState<ThemeSettings>(restaurant.theme);
const dirty = logo !== ... || banner !== ... || accent !== ... ||
  JSON.stringify(style) !== JSON.stringify(restaurant.theme);   // comparação profunda
saveBrand → updateRestaurantBrand({ logoUrl, bannerUrl, themeColor: accent, theme: style })
```

As 3 ocorrências da variável `theme` no componente (estado, `dirty`, payload) mudam
para `accent`; os botões da `PALETTE` passam a chamar `setAccent`.

**5 sub-seções novas**, na coluna de controles, abaixo de "Cor do cardápio", com o
mesmo padrão de rótulo existente:

1. **Tipografia** - `<select>` com `Padrão do sistema (DM Sans)` + os 4
2. **Fundo** - 5 chips de cor clara (`#f8f8f5`, `#f7f4ef`, `#f2f6f8`, `#f8f2f4`,
   `#f4f7f0`) + `Outra` (`input type=color`) · 5 chips de estampa com miniatura CSS
   real de cada uma
3. **Botões** - 3 miniaturas (pill/curvo/reta) desenhadas com as próprias
   proporções · 4 chips de **cor do texto do botão** (`Automático`/`Branco`/`Preto`/
   `Cinza escuro`)
4. **Cards** - 3 miniaturas (sem borda/elevado/com borda)
5. **Cor do texto** - 4 chips (`Automático`/`Branco`/`Preto`/`Cinza escuro`)

O botão "Salvar aparência" continua único.

### Pré-visualização (D9)

A pré-visualização deixa de ser mock com estilos inline e passa a:

1. Envolver todo o conteúdo numa `<div className="menu" style={themeVars(style, accent)}>`
2. Usar `fontLinkHref(style)` para injetar a fonte
3. Renderizar o chip de categoria, o card de produto e o CTA com as **mesmas classes**
   do `Customer` (`.btn-primary`, classe de card) em vez de `style={{...}}` fixo

Resultado: o que o dono vê é o que o cliente vê - fonte, fundo, estampa, cards e
botões incluídos.

## Fluxo de dados

```
MenuStudio ── saveBrand ──► updateRestaurantBrand({ themeColor: accent, theme: style })
                                  │
                                  ▼
                          restaurants.theme (jsonb) + restaurants.theme_color

fetchMembership / fetchPublicRestaurant ── select inclui theme ──► normalizeRestaurant
        (fallback legado sem a coluna → DEFAULT_THEME)
                                  │
                                  ▼
Customer / PublicMenu  <div className="menu" style={themeVars(...)}>
        └── fontLinkHref() injeta <link> se font ≠ null
```

## Erros e edge cases

| Caso | Comportamento |
|---|---|
| Banco sem a migração 05 | select do tier `BRAND` falha (coluna inexistente) → cadeia cai para `LEGACY` (sem `theme`) → `normalizeTheme(undefined)` → **pixel idêntico ao de hoje** |
| `theme` no banco com JSON malformado ou campo inválido | `normalizeTheme` descarta campo inválido e usa o default daquele campo - nunca lança |
| Fundo escolhido muito escuro | `--surface` escurece 12%, `--text` vira claro (luminância) |
| Accent com luminância alta (amarelo) | `--btn-fg` vira tinta escura; botão continua legível |
| Hover/active do botão com accent claro vs escuro | direção derivada da luminância - ver "CSS vars emitidas" |
| Fonte escolhida mas CDN fora do ar | `font-family` cai em `sans-serif` (stack do `--font-menu`) - cardápio continua utilizável |
| Dono com fundo escuro e card `Sem borda` | card funde com `--surface` (escurecido), não com branco |
| Preview no painel vs público | mesmo helper, mesma classe - idênticos por construção |
| `/cardapio/casa-do-patio` (demo, sem banco) | `DEFAULT_THEME` → idêntico ao atual |

## Riscos

1. **`.btn-primary` fora do escopo não muda** - se algum elemento do cardápio usar
   `.btn-primary` **fora** do container `.menu`, ele fica verde `#204a34` e ignora o
   tema. Mitigação: envolver **todo** o conteúdo dos dois renderizadores, sem exceção.
2. **Prévia divergindo do real** se um dos três elementos mockados não for trocado
   pelas classes reais. Mitigação: item de verificação manual nº 7.
3. **Estampa × banner** - o banner do topo cobre o fundo. Aceitável: a estampa
   aparece abaixo do hero, que é onde ela importa.
4. **`background` com duas funções** (`var(--menu-bg) var(--menu-pattern)`) exige
   que `--menu-pattern` seja `none` quando não há estampa - caso contrário a
   sintaxe é inválida e o fundo inteiro some. `themeVars` sempre escreve os dois
   valores juntos.

## Verificação

Automatizado (D16): `npx tsc --noEmit` + `pnpm format` + `pnpm build`.

Manual (dev server em `$PORT`):

1. Banco **sem** migração 05 → cardápio idêntico ao atual (DM Sans, card com borda,
   botão 11px verde)
2. Trocar fonte para Playfair → **mesa, corpo e títulos** do fluxo do QR viram
   Playfair; **painel, landing, `MfaGate` e `Settings` continuam DM Sans/Manrope**.
   Com fonte no padrão, títulos continuam Manrope (D3)
3. Fundo `#101010` + estampa Pontos → texto claro automático, cards com `--surface`
   escurecido
4. Accent amarelo `#f5d90b` → `--btn-fg` escuro
5. Override "Branco" manual vence o automático nos dois lugares (texto e botão)
6. Cards em `Sem borda` / `Elevado` / `Com borda` → 3 aparências distintas no card real
7. Prévia do `MenuStudio` **idêntica** a `/cardapio/<slug>` renderizado
8. Salvar, recarregar → persiste (conferir `theme` no SQL)
9. `/cardapio/casa-do-patio` (demo) → continua como está
10. Chips de categoria, hero, barra do carrinho e identificação → continuam usando o
    accent (sem regressão do S1)

## Checklist de implementação

- [x] `supabase/05_tema_cardapio.sql` (coluna + view recriada com `theme`)
- [x] `src/lib/theme.ts` (tipo, defaults, normalize, luminance, themeVars, fontes)
- [x] `src/index.css` - bloco `.menu` com as vars e os overrides de `.btn-primary`
- [x] `src/lib/auth.ts` - `theme` no tipo `Restaurant`, no `normalizeRestaurant` e
      nos campos de select
- [x] `src/lib/realdata.ts` - `theme` nos selects públicos e em
      `updateRestaurantBrand`
- [x] `src/Customer.tsx` - renomear `theme` → `accent`, adicionar `style`, envolver
      em `.menu` + `themeVars` + `fontLinkHref`, refatorar a lista fechada
- [x] `src/PublicSite.tsx` - mesmo tratamento no `PublicMenu` + call site
- [x] `src/TablePicker.tsx` + `src/App.tsx` - prop `style`, envolver em `.menu`,
      injetar fonte (D13); e nos demais call sites do `Customer` renomear a prop
- [x] `src/MenuStudio.tsx` - estado `accent`/`style`, 5 sub-seções, prévia WYSIWYG,
      `saveBrand` com `theme`
- [x] `PUBLICACAO.md` - item da migração 05
- [x] `tsc` + `format` + `build` + checklist manual

## `TablePicker` (incluso por D13)

`App.tsx` já renderiza a tela de escolha de mesa. Três passos:

1. Nova prop `style?: ThemeSettings` (mesmo nome do `Customer`)
2. Envolver a tela inteira em `<div className="menu" style={themeVars(style, accent)}>`
   - o accent vem do mesmo restaurante já carregado em `App`
3. `fontLinkHref(style)` injetado como nos demais renderizadores

A tela usa `page-title` (título grande) → ganha a fonte escolhida via
`--font-heading`. Chips/CTA da tela caem sob o escopo `.menu` automaticamente.

## Fora deste spec

Decisões compartilhadas: `2026-10-02-roadmap-s1-s7.md` (T1, T2, T6, T7).
Próximo ciclo: **S3 - Estúdio de QR**.
