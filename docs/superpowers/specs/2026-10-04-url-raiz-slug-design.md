# URL pública na raiz — `qrmesacardapio.com.br/<slug>` (sem o prefixo `/cardapio/`)

Data: 2026-10-04
Status: **aprovado pelo usuário (2026-10-04)** — pronto para implementação
Specs relacionados: `2026-10-02-s3-qr-studio-design.md` (geração de QR), `2026-10-02-cardapio-publico-identidade-design.md`

## Objetivo

Trocar o endereço público do cardápio de `qrmesacardapio.com.br/cardapio/<slug>` para
`qrmesacardapio.com.br/<slug>`, valendo para as três rotas públicas:

| Formato atual (legado) | Formato novo (canonical) | Significado |
|---|---|---|
| `/cardapio/<slug>` | `/<slug>` | Cardápio público do restaurante |
| `/cardapio/<slug>/mesa` | `/<slug>/mesa` | Cliente sem mesa escolhida |
| `/cardapio/<slug>/mesa/<n>` | `/<slug>/mesa/<n>` | Pedido na mesa `<n>` |

Restrições aprovadas pelo usuário:

1. **Compatibilidade**: os links legados com `/cardapio/...` (QR impresso, compartilhamentos)
   continuam funcionando e são **redirecionados para o formato novo** (URL canônica única).
2. **Slugs reservados**: nome de rota da plataforma não pode virar endereço de restaurante —
   o Settings **bloqueia** o save.

---

## 1. Contexto atual (mapeamento)

- Parsing das rotas públicas (3 regex duplicadas):
  - `src/App.tsx:644` `realQrRoute` = `/cardapio/<slug>/mesa/<n>`
  - `src/App.tsx:646` `tablelessRoute` = `/cardapio/<slug>/mesa`
  - `src/PublicSite.tsx:1388` `menuMatch` = `/cardapio/<slug>`
- Geradores de URL (todos escrevem `/cardapio/...`):
  - `src/App.tsx:1260` `qrPrefix = /cardapio/${slug}/mesa/`
  - `src/App.tsx:1618` `publicUrl` do `Customer`
  - `src/QrStudio.tsx:213-216` URL do QR genérico (fallback `origin/cardapio`)
  - `src/MenuStudio.tsx:51` `shareUrl` + texto em `:847`
  - `src/Settings.tsx:93` `shareUrl` + texto em `:577`
  - `src/PublicSite.tsx:51` `menuPath` (demo), `:730-731` links `mesaPath`
- `src/App.tsx:93` `DEMO_SLUG = "casa-do-patio"`; `src/lib/realdata.ts:1133` `slugify`
  produz apenas `[a-z0-9-]` (máx. 48) — define o charset do parser.
- `vercel.json` já reescreve tudo para `/index.html` (SPA fallback) — nenhuma config de
  servidor é necessária; o redirect será **no cliente** para valer também no dev server.

---

## 2. Formato de rota e canonicalização

### 2.1 Formato novo

`/<slug>`, `/<slug>/mesa`, `/<slug>/mesa/<n>` — slug lowercased antes de qualquer uso
(`/Restaurante-X/...` funciona e vira `/restaurante-x/...`).

### 2.2 Redirect do legado (no cliente)

Ao montar o `App`, o `pathname` é canonicalizado antes de virar estado e o `history.replaceState`
sincroniza a barra de endereço (idempotente — seguro com o duplo invoke do StrictMode):

| Entrada | Saída |
|---|---|
| `/cardapio/<slug>/mesa/<n>` | `/<slug>/mesa/<n>` |
| `/cardapio/<slug>/mesa` | `/<slug>/mesa` |
| `/cardapio/<slug>` | `/<slug>` |
| `/cardapio` (demo) | `/${DEMO_SLUG}` |
| `/cardapio/planos` (slug reservado) | `/planos` (plataforma vence) |
| qualquer outra | mantida (após `normalizePath`, que já remove `/` final) |

`query string` é preservada no redirect (`?table=...` do QR legado continua chegando).
Navegação interna nunca gera caminho legado depois que os geradores forem trocados —
o redirect existe só para URL digitada/antiga.

### 2.3 Slugs reservados

Lista única em `src/lib/routes.ts`:

```
app, super-admin, mesa, cardapio, login, cadastro, esqueci-senha, redefinir-senha,
planos, termos, privacidade, pagina-nao-encontrada, 404, assets, casa-do-patio
```

Regras:

- `parsePublicRoute()` retorna `null` para slug reservado → a rota nunca vira página de
  restaurante (plataforma vence).
- `canonicalPath()` ainda converte o legado ( `/cardapio/planos` → `/planos` ).
- `casa-do-patio` é reservado porque o fluxo demo é hardcoded com esse slug.
- `Settings` bloqueia o save quando `slugify(placeSlug)` cai na lista (mensagem: endereço
  reservado, escolha outro). Lista declarada ao lado do parser — adicionar rota nova é uma
  edição só.

---

## 3. Módulo novo `src/lib/routes.ts` (fonte única)

```ts
export const DEMO_SLUG = "casa-do-patio";
export const RESERVED_SLUGS: ReadonlySet<string>;
export function isReservedSlug(slug: string): boolean;

export type PublicRoute =
  | { slug: string; mode: "menu";     table: null }
  | { slug: string; mode: "mesaList"; table: null }
  | { slug: string; mode: "order";    table: number };

export function parsePublicRoute(path: string): PublicRoute | null;
// aceita formato novo E legado /cardapio/... ; slug lowercased ; reservado -> null

export function menuPath(slug: string): string;              // "/<slug>"
export function tableListPath(slug: string): string;          // "/<slug>/mesa"
export function tableQrPath(slug: string, table: number): string; // "/<slug>/mesa/<n>"
export function tableQrPrefix(slug: string): string;          // "/<slug>/mesa/"
export function menuUrl(slug: string): string;                // origin + menuPath
export function canonicalPath(path: string): string;          // legado -> novo (2.2)
```

---

## 4. Mudanças por arquivo

| Arquivo | Mudança |
|---|---|
| `src/lib/routes.ts` | **novo** — API da seção 3 |
| `src/App.tsx:93` | importa `DEMO_SLUG` (remove a constante local) |
| `src/App.tsx:627` | `useState` inicial: `canonicalPath(normalizePath(pathname))` + `replaceState` (preserva `search`) |
| `src/App.tsx:644-652` | 2 regex + `routeSlug`/`realSlug` viram `parsePublicRoute(path)`; demo = `slug === DEMO_SLUG && mode !== "menu"` |
| `src/App.tsx:1260` | `qrPrefix = tableQrPrefix(restaurant.slug)` |
| `src/App.tsx:1618` | `publicUrl = menuUrl(restaurant.slug)` |
| `src/PublicSite.tsx:51` | `menuPath = \`/${DEMO_SLUG}\`` (importado) |
| `src/PublicSite.tsx:1388-1389` | `menuMatch` → `parsePublicRoute(path)`; `RestaurantPage` quando `mode === "menu" && slug !== DEMO_SLUG` |
| `src/PublicSite.tsx:730-731` | `mesaPath` → `tableQrPath` / `tableListPath` |
| `src/PublicSite.tsx:1417,1518` | remove o teste morto `path === "/cardapio"` (canônico nunca chega) |
| `src/QrStudio.tsx:213-216` | `genericSlug` deriva de `qrPrefix`; URL = `origin + menuPath(slug)`; fallback sem slug = `origin + menuPath(DEMO_SLUG)` |
| `src/MenuStudio.tsx:51,847` | `shareUrl` via `menuUrl`; texto mostra `/{slug}` |
| `src/Settings.tsx:93,577` | `shareUrl`/texto via helpers; **bloqueio de slug reservado** com erro inline no save |
| `src/lib/realdata.ts:1132` | comentário: endereço público `/<slug>` |

## 5. Casos de borda

- `/` com `?table=` (QR legado) — inalterado (`legacyQr` continua tratado antes).
- `/mesa` e `/mesa/...` (fluxo demo sem slug) — inalterados; `mesa` é reservado, então
  `parsePublicRoute("/mesa")` retorna `null` e não briga com o fluxo demo.
- `/app`, `/super-admin` e subrotas — reservados; comportamento privado inalterado.
- Slug inexistente → `RestaurantPage` já responde com o 404 de cardápio (D11 do S1), agora
  via `/<slug>`; a mensagem única (slug inexistente = cardápio suspenso) é mantida.
- URL com maiúsculas ou barra final → normalizada antes do parse.
- Arquivos reais (`/assets/*`, `favicon`) continuam sendo servidos pelo Vercel antes do rewrite.

## 6. Verificação / critérios de aceitação

1. `npx tsc --noEmit`, `pnpm format`, `pnpm build` verdes.
2. Dev server (Edge headless, rotas públicas — sem login):
   - `/cardapio/casa-do-patio` → barra vira `/casa-do-patio` e o demo renderiza;
   - `/cardapio/casa-do-patio/mesa/2?table=2` → fluxo demo com a query preservada;
   - `/casa-do-patio/mesa/2` → mesmo fluxo direto;
   - `/planos`, `/login`, `/termos` → páginas da plataforma (nunca `RestaurantPage`);
   - `/slug-que-nao-existe` → 404 de cardápio;
   - `/` e `/mesa` → inalterados.
3. `rg '/cardapio' src` → só `routes.ts` (canonicalização/parse do legado).
4. Settings com slug reservado (ex.: `planos`) → save bloqueado com erro.
5. Antes do deploy: conferir no banco se algum `restaurants.slug` existente está na lista de
   reservados (nesse caso a casa ficaria inacessível na raiz — renomear o slug dela).

## Fora de escopo

- Redirect 301 no servidor (`vercel.json`) e SEO/sitemap — o redirect canônico é no cliente.
- Mudança de domínio/DNS e migração de QRs impressos em outro domínio (fora do caminho de
  origem: a URL usada é `window.location.origin`).
- Regras de slug no banco — a validação é só no Settings.
