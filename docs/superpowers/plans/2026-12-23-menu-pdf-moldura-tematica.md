# PDF do Cardápio com Moldura Temática - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O botão "PDF do Cardápio" (Manager → Produtos) passa a gerar um PDF A4 com a moldura temática salva no QR (`qr_style`): capa full-bleed com a moldura + logo + nome, internas com borda/títulos/preços na cor de acento da moldura e rodapé paginado.

**Architecture:** Três unidades pequenas: `frameAccent` (cor de acento legível por moldura, em `qrFrames.ts`), `renderMenuCover` (capa em canvas reusando `paintFrameCanvas`, em novo `menuPdfCover.ts`) e `generateMenuPdf` (montagem do PDF com opções, em `menuPdf.ts`). O `Operations.tsx` só costura: normaliza o estilo, renderiza a capa (assíncrono) e chama o gerador. Canvas indisponível ou falha → `null` → capa vetorial de fallback; exportar nunca lança.

**Tech Stack:** React 19 + Vite + TypeScript, jsPDF 4.x (já é dependência), canvas 2D nativo do browser, Vitest + jsdom, oxfmt.

**Spec:** `docs/superpowers/specs/2026-12-23-menu-pdf-moldura-tematica-design.md`

## Global Constraints

- Toolchain via mise: rodar testes com `pnpm test` (vitest run, ambiente jsdom) e formatar com `pnpm format` (oxfmt). Nenhuma dependência nova.
- **O working tree tem alterações não commitadas de terceiros.** Todo commit faz `git add` SOMENTE dos arquivos listados na task - nunca `git add -A`/`git add .`.
- Estilo de commit do repo: conventional commits com descrição em pt-BR (ex.: `feat(pdf): ...`).
- Copy de UI em pt-BR; strings com apóstrofo usam aspas duplas (AGENTS.md).
- jsdom NÃO tem canvas 2D (`getContext("2d")` → `null`): todo código de canvas guarda contra isso e degrada para `null`. Testes unitários nunca dependem de canvas real.
- A identidade visual vem somente de `restaurants.qr_style` (prop `qrStyle` já existente no Manager) - zero mudança de banco.
- Constantes fixadas pelo spec (usar exatamente): canvas da capa A4 300 DPI = **2480 × 3508 px**; `tint(cor, -30)` para acentos; borda interna inset **8 mm**, espessura **0,5 mm**, raio **3 mm**; rodapé **8 pt, cinza (120,120,120), centralizado em x=105 mm, y=292 mm**; timeout de fontes **2 s**.

## Review Focus

Falhas mais prováveis de morder quem usa o PDF - cada uma tem teste/verificação na task dona:

1. **Logo cross-origin sem CORS "tainta" o canvas** → `toDataURL` lança → exportação não pode falhar: `renderMenuCover` devolve `null` e o PDF sai com capa vetorial (Task 2 teste de guarda; Task 3 teste "coverImage inválida não quebra"; Task 5 checagem manual com logo real).
2. **Nome do restaurante muito longo estoura a capa** → word-wrap com no máximo 4 linhas e fonte que encolhe até caber (Task 2 implementação; Task 5 checagem manual com nome grande).
3. **Banco antigo sem `qr_style`** → `normalizeQrStyle(null)` cai em defaults (moldura "nenhuma") → PDF com acento da casa e sem borda, sem lançar (Task 3 teste "sem estilo não lança"; Task 4 wiring com estilo salvo).
4. **PDF pesado demais** (capa PNG 300 DPI + muitas páginas) → verificação manual de tamanho (< ~5 MB) na Task 5; se estourar, o plano de follow-up é baixar para 200 DPI (constante única em `menuPdfCover.ts`).
5. **Descrição de produto longa colide com o rodapé/borda** → limiares de quebra de página existentes (~30 mm categoria / ~25 mm produto) já respeitam a zona do rodapé; checagem manual na Task 5.

---

### Task 1: `frameAccent` - cor de acento legível por moldura

**Files:**
- Modify: `src/lib/qrFrames.ts` (adicionar no fim do arquivo, junto de `tint`)
- Test: `src/lib/qrFrames.test.ts` (novo)

**Interfaces:**
- Consumes: `QrFrame` e `QR_FRAME_VALUES` de `../data`; `tint(hex, percent)` já exportado em `qrFrames.ts`.
- Produces: `frameAccent(frame: QrFrame, fg: string): string` - hex de acento seguro para papel branco. Molduras com cor-assinatura → `tint(assinatura, -30)`; demais → `fg` verbatim. Tasks 3 consome esta função.

- [x] **Step 1: Escrever o teste que falha** - `src/lib/qrFrames.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { QR_FRAME_VALUES } from "../data";
import { frameAccent } from "./qrFrames";

const FG = "#1e4433";

describe("frameAccent", () => {
  it("devolve hex válido para todas as molduras", () => {
    for (const frame of QR_FRAME_VALUES) {
      expect(frameAccent(frame, FG)).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("tom default usa a cor da casa verbatim", () => {
    for (const frame of ["nenhuma", "solido", "floral", "gradiente-suave", "geometrico", "glassmorphism", "minimal-line"] as const) {
      expect(frameAccent(frame, FG)).toBe(FG);
    }
  });

  it("molduras com assinatura escurecem a cor própria (tint -30)", () => {
    expect(frameAccent("madeira", FG)).toBe("#562c00"); // #a27844
    expect(frameAccent("dourado", FG)).toBe("#886300"); // #d4af37
    expect(frameAccent("neon", FG)).toBe("#00a4b3"); // #00f0ff
  });
});
```

- [x] **Step 2: Rodar e verificar falha**

Run: `pnpm vitest run src/lib/qrFrames.test.ts`
Expected: FAIL - `frameAccent` não é exportado.

- [x] **Step 3: Implementar em `src/lib/qrFrames.ts`**

Adicionar após `tint`:

```ts
/** Cor-assinatura das molduras escuras/temáticas (usada em paintFrameCanvas). */
const FRAME_SIGNATURES: Partial<Record<QrFrame, string>> = {
  madeira: "#a27844",
  tropical: "#10b981",
  neon: "#00f0ff",
  dourado: "#d4af37",
  vintage: "#7a4e22",
  "vintage-paper": "#7a4e22",
  "neon-gradient": "#8a2be2",
  holografico: "#7873f5",
  marble: "#d4af37",
  watercolor: "#5a8296",
  "paper-craft": "#8a8069",
  industrial: "#e0b23c",
  "minimalista-dark": "#8a8a8a",
};

/**
 * Cor de acento legível em papel branco para as páginas internas do PDF.
 * Assinatura escurecida (tint -30); molduras de tom "default" usam a cor da casa.
 */
export function frameAccent(frame: QrFrame, fg: string): string {
  const signature = FRAME_SIGNATURES[frame];
  return signature ? tint(signature, -30) : fg;
}
```

- [x] **Step 4: Rodar e verificar passa**

Run: `pnpm vitest run src/lib/qrFrames.test.ts`
Expected: PASS (3 testes).

- [x] **Step 5: Commit**

```bash
git add src/lib/qrFrames.ts src/lib/qrFrames.test.ts
git commit -m "feat(pdf): frameAccent - cor de acento legível por moldura"
```

---

### Task 2: `renderMenuCover` - capa A4 em canvas com a moldura

**Files:**
- Create: `src/lib/menuPdfCover.ts`
- Test: `src/lib/menuPdfCover.test.ts` (novo)

**Interfaces:**
- Consumes: `QrStyle`, `qrFontStack` de `../data`; `paintFrameCanvas`, `frameTextColors` de `./qrFrames`.
- Produces: `renderMenuCover(input: { style: QrStyle; restaurantName: string; logoUrl?: string }): Promise<string | null>` - dataURL PNG da capa (A4 300 DPI) ou `null` quando não der (sem canvas, toDataURL bloqueado, etc.). Task 4 consome.

- [x] **Step 1: Escrever o teste que falha** - `src/lib/menuPdfCover.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { defaultQrStyle } from "../data";
import { renderMenuCover } from "./menuPdfCover";

describe("renderMenuCover", () => {
  it("devolve null quando não há canvas 2d (jsdom)", async () => {
    await expect(
      renderMenuCover({ style: defaultQrStyle, restaurantName: "Santa Terezinha" }),
    ).resolves.toBeNull();
  });

  it("não lança com logoUrl que não carrega", async () => {
    await expect(
      renderMenuCover({
        style: { ...defaultQrStyle, frame: "dourado", fg: "#123456" },
        restaurantName: "X".repeat(120),
        logoUrl: "https://exemplo.invalid/logo.png",
      }),
    ).resolves.toBeNull();
  });
});
```

- [x] **Step 2: Rodar e verificar falha**

Run: `pnpm vitest run src/lib/menuPdfCover.test.ts`
Expected: FAIL - módulo `./menuPdfCover` não existe.

- [x] **Step 3: Implementar `src/lib/menuPdfCover.ts`**

Estrutura fixa (valores do spec - o corpo é mecânico):

- `const COVER_W = 2480; const COVER_H = 3508;` (A4 @ 300 DPI).
- Guarda inicial: `const canvas = document.createElement("canvas"); canvas.width = COVER_W; canvas.height = COVER_H; const ctx = canvas.getContext("2d"); if (!ctx) return null;`
- Fontes: `await Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise((r) => setTimeout(r, 2000))]);`
- Fundo: `paintFrameCanvas(ctx, style.frame, style.fg, COVER_W, COVER_H)`; `const colors = frameTextColors(style.frame, style.fg); const font = qrFontStack(style.font);`
- Logo (se `logoUrl`): helper local `loadImage(src): Promise<HTMLImageElement | null>` com `crossOrigin = "anonymous"` (resolve `null` no `onerror`, nunca rejeita). Se carregou: encaixar na caixa `0.40·COVER_W × 0.18·COVER_H` preservando proporção, centrado em x, topo em `y ≈ 0.14·COVER_H`; falha → desenhar sem logo.
- Nome: `restaurantName.toUpperCase()`; quebra de linha com `ctx.measureText` em `maxWidth = 0.72·COVER_W`; fonte `700 ${Math.round(0.075·COVER_W)}px ${font}`; se passar de 4 linhas, multiplicar o tamanho por 0.9 e re-quebrar (máximo 4 linhas, mínimo `0.04·COVER_W`); desenhar centralizado a partir de `y ≈ 0.44·COVER_H`, entrelinha `1.15×` o tamanho, cor `colors.primary`.
- Filete + chamada: abaixo do nome (+ `0.06·COVER_H`), linha central de `0.30·COVER_W` em `colors.badgeBg` (lineWidth ~4 px); depois `"CARDÁPIO"` em `600 ${Math.round(0.032·COVER_W)}px ${font}`, cor `colors.secondary`, centralizado; se `"letterSpacing" in ctx`, aplicar `${Math.round(0.012·COVER_W)}px`.
- Retorno: `try { return canvas.toDataURL("image/png"); } catch { return null; }` (canvas tainted por cross-origin sem CORS cai aqui).

- [x] **Step 4: Rodar e verificar passa**

Run: `pnpm vitest run src/lib/menuPdfCover.test.ts`
Expected: PASS (2 testes - em jsdom a guarda devolve `null` antes de desenhar).

- [x] **Step 5: Commit**

```bash
git add src/lib/menuPdfCover.ts src/lib/menuPdfCover.test.ts
git commit -m "feat(pdf): renderMenuCover - capa A4 300DPI com a moldura do QR"
```

---

### Task 3: `generateMenuPdf` com opções - capa, acentos da moldura e rodapé

**Files:**
- Modify: `src/lib/menuPdf.ts` (substituir a assinatura/uso de `generateMenuPdf`; `buildMenuLines`/`MenuLine`/`downloadMenuPdf` intactos)
- Test: `src/lib/menuPdf.test.ts` (novo)

**Interfaces:**
- Consumes: `frameAccent` (Task 1); `QrFrame` de `../data`; `MenuLine`/`buildMenuLines` existentes.
- Produces:
  ```ts
  export type MenuPdfOptions = {
    coverImage?: string; // dataURL PNG pronto (renderMenuCover)
    frame?: QrFrame; // moldura p/ acentos e borda das internas
    fg?: string; // cor da casa
    logoDataUrl?: string; // usada SÓ na capa de fallback vetorial
  };
  export function generateMenuPdf(
    lines: { category: string; lines: MenuLine[] }[],
    restaurantName: string,
    accent: string,
    options?: MenuPdfOptions,
  ): jsPDF;
  ```
  Os params posicionais antigos `logoDataUrl`/`bannerDataUrl` SAEM (nenhum chamador os usa - só `Operations.tsx:1508`, que passa 3 args). Task 4 consome.

- [x] **Step 1: Escrever o teste que falha** - `src/lib/menuPdf.test.ts`

```ts
import { describe, expect, it } from "vitest";
import type { Product } from "../data";
import { buildMenuLines, generateMenuPdf } from "./menuPdf";

const product = (
  overrides: Partial<Product> & Pick<Product, "id" | "name" | "category">,
): Product => ({
  description: "",
  price: 10,
  image: "",
  available: true,
  stockQty: null,
  windows: [],
  ...overrides,
});

const lines = [
  {
    category: "Lanches",
    lines: [
      { name: "X-Burger", description: "Pão e burguer", price: 32.9, extras: [{ name: "Bacon", price: 4 }] },
      { name: "Misto", description: "", price: 18, extras: [] },
    ],
  },
  { category: "Bebidas", lines: [{ name: "Coca", description: "350ml", price: 7.9, extras: [] }] },
];

describe("generateMenuPdf", () => {
  it("gera capa + internas sem estilo (fallback) sem lançar", () => {
    const pdf = generateMenuPdf(lines, "Casa do Pátio", "#1e4433");
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2); // capa + internas
  });

  it("gera capa + internas com moldura", () => {
    const pdf = generateMenuPdf(lines, "Casa", "#1e4433", { frame: "dourado", fg: "#1e4433" });
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2);
  });

  it("coverImage inválida não quebra a exportação (capa vetorial de fallback)", () => {
    expect(() =>
      generateMenuPdf(lines, "Casa", "#1e4433", { coverImage: "data:image/png;base64,INVALIDO" }),
    ).not.toThrow();
  });

  it("muitas categorias paginam sem lançar", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      category: `Categoria ${i}`,
      lines: [{ name: `Produto ${i}`, description: "x".repeat(200), price: 9.9, extras: [] }],
    }));
    const pdf = generateMenuPdf(many, "Casa", "#1e4433", { frame: "neon", fg: "#1e4433" });
    expect(pdf.getNumberOfPages()).toBeGreaterThan(2);
  });
});

describe("buildMenuLines", () => {
  it("filtra indisponíveis e ordena pela ordem de categorias", () => {
    const products = [
      product({ id: "a", name: "X-Burger", category: "Lanches" }),
      product({ id: "b", name: "Sumo", category: "Bebidas", available: false }),
      product({ id: "c", name: "Coca", category: "Bebidas" }),
    ];
    const result = buildMenuLines(products, ["Lanches", "Bebidas"], []);
    expect(result.map((group) => group.category)).toEqual(["Lanches", "Bebidas"]);
    expect(result[0].lines.map((line) => line.name)).toEqual(["X-Burger"]);
    expect(result[1].lines.map((line) => line.name)).toEqual(["Coca"]);
  });
});
```

- [x] **Step 2: Rodar e verificar falha**

Run: `pnpm vitest run src/lib/menuPdf.test.ts`
Expected: FAIL em **"gera capa + internas sem estilo (fallback) sem lançar"** e em **"gera capa + internas com moldura"** - hoje o PDF sai com 1 página (sem capa). Os outros três são pin de regressão e já passam (o 4º argumento é ignorado em runtime; o vitest não type-checka).

- [x] **Step 3: Implementar em `src/lib/menuPdf.ts`**

Decisões fixas (o corpo é mecânico em cima delas):

- `accentRgb = options.frame && options.fg ? hexToRgb(frameAccent(options.frame, options.fg)) : hexToRgb(accent)` (helper `hexToRgb` já existe no arquivo).
- **Capa (página 1), sempre existe:**
  - Com `options.coverImage`: `try { pdf.addImage(options.coverImage, "PNG", 0, 0, 210, 297, undefined, "FAST"); } catch { capaVetorial(); }` - padrão igual ao `qrExport.ts:615`.
  - `capaVetorial()` (fallback sem imagem): `setFillColor(...accentRgb)` + `rect(0, 0, 210, 297, "F")`; se `options.logoDataUrl`, `try { addImage(logoDataUrl, "PNG", 95, 90, 20, 20) } catch {}`; nome em helvetica bold 30, branco, `align: "center"` em x=105, y=150 (quebra com `splitTextToSize(…, 170)`, entrelinha 12); `"CARDÁPIO"` bold 14 branco centralizado 10 mm abaixo do nome.
  - Depois da capa: `pdf.addPage()`.
- **Internas:** mesmo loop de categorias/produtos de hoje, com a tipografia nova:
  - Categoria: caixa alta bold **14 pt** em `accentRgb` + filete 0,3 mm em `accentRgb`.
  - Produto: nome bold **11,5 pt** `(34,34,34)`; preço à direita bold em `accentRgb`; descrição itálico **9,5 pt** `(102,102,102)`; adicionais **9 pt** `(136,136,136)` no formato `+ nome - R$ x`.
  - Quebras de página: limiares existentes (`y > pageHeight - 30` categoria; `y > pageHeight - 25` produto).
- **Passada final (depois do conteúdo):**
  - `const total = pdf.getNumberOfPages();`
  - Se `options.frame && options.fg`: para as páginas **2..total**, `setPage(i)`, `setLineWidth(0.5)`, `setDrawColor(...accentRgb)`, `roundedRect(8, 8, 194, 281, 3, 3, "S")` (sem borda na capa).
  - Para as páginas **2..total** (sempre, com ou sem moldura): `setPage(i)`, fonte 8 pt `(120,120,120)`, texto `` `${restaurantName} · Página ${i} de ${total}` `` centralizado (`align: "center"`, x=105, y=292).

- [x] **Step 4: Rodar e verificar passa**

Run: `pnpm vitest run src/lib/menuPdf.test.ts`
Expected: PASS (5 testes).

- [x] **Step 5: Commit**

```bash
git add src/lib/menuPdf.ts src/lib/menuPdf.test.ts
git commit -m "feat(pdf): generateMenuPdf com capa em moldura, acentos e rodapé"
```

---

### Task 4: Wiring no botão "PDF do Cardápio" + teste do Manager

**Files:**
- Modify: `src/Operations.tsx` (`handleExportMenuPdf`, ~linhas 1506-1511; import de `renderMenuCover`)
- Test: `src/Operations.test.tsx` (adicionar mock de `./lib/menuPdfCover` + teste do Manager)

**Interfaces:**
- Consumes: `renderMenuCover` (Task 2), `generateMenuPdf` com `MenuPdfOptions` (Task 3), `normalizeQrStyle`/`defaultQrStyle`/`QrStyle` (já importados em Operations.tsx); props existentes do Manager: `qrStyle`, `logoUrl`, `accent`, `restaurantName`, `products`, `categories`, `menuExtras`.
- Produces: nada novo exportado - só o comportamento do botão.

- [x] **Step 1: Escrever o teste que falha** - em `src/Operations.test.tsx`

Junto aos mocks existentes (após o mock de `./lib/menuPdf`) e ajustando o import
(`import { Kitchen, Manager } from "./Operations";` + `defaultQrStyle` de `./data`):

```ts
vi.mock("./lib/menuPdfCover", () => ({ renderMenuCover: vi.fn(async () => null) }));
```

Novo describe:

```tsx
describe("Manager - PDF do Cardápio", () => {
  it("exporta o PDF usando a moldura salva no estilo do QR", async () => {
    render(
      <Manager
        products={[]}
        categories={[]}
        tables={[]}
        suggestions={{}}
        onProducts={vi.fn()}
        onCategories={vi.fn()}
        restaurantId="r1"
        selfId="u1"
        restaurantName="Santa Terezinha"
        accent="#1e4433"
        qrStyle={{ ...defaultQrStyle, frame: "dourado", fg: "#123456" }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /PDF do Cardápio/ }));
    // Flush do handler assíncrono (renderMenuCover → generateMenuPdf → download).
    await act(async () => {});
    const { generateMenuPdf, downloadMenuPdf } = await import("./lib/menuPdf");
    const { renderMenuCover } = await import("./lib/menuPdfCover");
    expect(renderMenuCover).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantName: "Santa Terezinha" }),
    );
    expect(generateMenuPdf).toHaveBeenCalledWith(
      expect.anything(),
      "Santa Terezinha",
      "#1e4433",
      expect.objectContaining({ frame: "dourado", fg: "#123456" }),
    );
    expect(downloadMenuPdf).toHaveBeenCalled();
  });
});
```

(`expect.anything()` no 1º argumento casa com o `[]` do mock de `buildMenuLines`; o
`afterEach(vi.clearAllMocks)` do arquivo já limpa os mocks entre testes.)

- [x] **Step 2: Rodar e verificar falha**

Run: `pnpm vitest run src/Operations.test.tsx`
Expected: FAIL - `renderMenuCover` ainda não é chamado pelo botão (e/oou `generateMenuPdf` sem o 4º argumento).

- [x] **Step 3: Implementar o wiring em `src/Operations.tsx`**

Importar `renderMenuCover` de `./lib/menuPdfCover` e substituir o corpo de `handleExportMenuPdf` por:

```ts
const handleExportMenuPdf = async () => {
  const style = normalizeQrStyle(qrStyle ?? defaultQrStyle);
  const lines = buildMenuLines(products, categories, menuExtras);
  const cover = await renderMenuCover({ style, restaurantName, logoUrl });
  const pdf = generateMenuPdf(lines, restaurantName, accent, {
    coverImage: cover ?? undefined,
    frame: style.frame,
    fg: style.fg,
    logoDataUrl: cover ? undefined : logoUrl || undefined,
  });
  downloadMenuPdf(pdf, `${restaurantName.replace(/\s+/g, "_")}_cardapio.pdf`);
  toast("Cardápio exportado em PDF", "success");
};
```

(`toast`, `normalizeQrStyle`, `defaultQrStyle`, `buildMenuLines`, `generateMenuPdf`, `downloadMenuPdf` já existem no escuro/arquivo - não reimportar o que já está lá.)

- [x] **Step 4: Rodar e verificar passa + suíte cheia**

Run: `pnpm vitest run src/Operations.test.tsx`
Expected: PASS (todos os testes do arquivo, incluindo os 3 de Kitchen).

Run: `pnpm test`
Expected: suíte inteira verde.

- [x] **Step 5: Commit**

```bash
git add src/Operations.tsx src/Operations.test.tsx
git commit -m "feat(pdf): botão PDF do Cardápio usa a moldura salva no QR"
```

---

### Task 5: Verificação final (format + manual no navegador)

**Files:**
- Nenhum novo (correções eventuais voltam para a task dona, com commit próprio).

- [x] **Step 1: Format**

Run: `pnpm format`
Se o oxfmt alterou arquivos deste trabalho: `git add` SOMENTE esses arquivos e commitar `chore: oxfmt no PDF do cardápio`.

- [x] **Step 2: Suíte completa**

Run: `pnpm test`
Expected: tudo verde.

- [ ] **Step 3: Checagem manual no navegador** (dev server rodando em localhost:8443 - painel de preview)

1. No QrStudio, salvar uma moldura chamativa (ex.: **Bistrô Floral** ou **Ouro Elegance**) com logo cadastrado.
2. Manager → aba Produtos → **"PDF do Cardápio"**: abrir o `Santa_Terezinha_cardapio.pdf` (ou o nome do restaurante) e conferir:
   - capa com o fundo INTEIRO da moldura + logo + nome + "CARDÁPIO", cores coerentes com a prévia do designer;
   - internas com borda fina, títulos de categoria e preços na cor de acento da moldura;
   - rodapé "Nome · Página X de Y" a partir da página 2;
   - adicionais ("+ item - R$ x") presentes; arquivo < ~5 MB.
3. Repetir com **Cyber Neon** e **Rústico Madeira** (acentos diferentes na capa/internas).
4. Cenário fallback: estilo sem moldura (ou QrStyle nulo) → capa vetorial na cor da casa, sem borda, sem erro no console.
5. Nome de restaurante comprido (ex.: "Restaurante Santa Terezinha da Barra") → capa com no máximo 4 linhas, sem estourar.

- [ ] **Step 4: Se algo falhar** - corrigir na task dona (TDD: teste primeiro quando for lógica), commitar com o escopo do bug.