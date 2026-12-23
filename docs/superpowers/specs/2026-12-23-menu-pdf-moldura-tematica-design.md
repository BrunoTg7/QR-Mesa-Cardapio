# PDF do Cardápio com Moldura Temática — Design

Data: 2026-12-23
Status: aprovado pelo dono do produto (design validado em conversa)

## Contexto

O botão **"PDF do Cardápio"** (Manager → aba Produtos, `src/Operations.tsx`) gera hoje um
PDF A4 simples (`src/lib/menuPdf.ts`): Helvetica, cor de destaque, sem identidade visual.
Ao mesmo tempo, o **designer de QR** (`src/QrStudio.tsx`) permite escolher uma **Moldura
Temática** (20 estilos: Bistrô Floral, Rústico Madeira, Ouro Elegance, Cyber Neon…) junto
com cor da casa e fonte do cartão; tudo é salvo em `restaurants.qr_style` e já existe
pintura em canvas (`paintFrameCanvas`) usada na exportação 300 DPI dos cartões de mesa —
"a MESMA linguagem visual da prévia (DOM) — o dono precisa ver no preview exatamente o
que sai impresso".

O dono quer que o PDF do cardápio (impresso e colocado na mesa) **use a moldura salva no
QR Codes das mesas** e seja algo bonito que chame atenção.

## Objetivo

O "PDF do Cardápio" passa a gerar um PDF A4 com a identidade visual da moldura temática
salva no estilo do QR:

- **Capa (página 1):** fundo inteiro da moldura + logo (se houver) + nome do restaurante
  + a palavra "CARDÁPIO", com cores e fonte coerentes com a moldura.
- **Páginas internas:** cardápio por categoria (produtos disponíveis + adicionais) com
  borda, títulos e preços na cor de acento da moldura, hierarquia tipográfica melhor que
  hoje e rodapé com nome + número de página.

Sem novas telas: o botão continua onde está (Manager → Produtos → "PDF do Cardápio").

## Fora de escopo (v1)

- Banner na capa (o Manager não recebe `bannerUrl`; pode entrar depois).
- Botão/atropelo no QrStudio (o PDF continua saindo só do Manager).
- Fontes customizadas embutidas no jsPDF (internas usam Helvetica; a capa usa a fonte do
  cartão via canvas, que já está carregada na página).
- Cartão de mesa com QR em moldura (já existe: folhas de impressão/ficha do QrStudio e do Caixa).
- O redesign do caixa (abertura automática, relatórios, recibo no caixa) é um trabalho
  separado — spec própria, a fazer depois deste.

## Decisões de produto (validadas)

1. **Formato:** cardápio completo com moldura (não um cartão de mesa único).
2. **Fonte da identidade:** o estilo salvo no QR (`qr_style.frame`, `qr_style.fg`,
   `qr_style.font`) — o que foi escolhido no designer é o que sai no PDF.
3. **Fallback:** sem estilo salvo (ou canvas indisponível), o PDF continua gerado —
   capa vetorial simples na cor de destaque + internas neutras. Exportar nunca pode falhar.

## Arquitetura

### 1. `src/lib/qrFrames.ts` — novo helper `frameAccent`

```ts
export function frameAccent(frame: QrFrame, fg: string): string;
```

Cor de acento **legível em papel branco** para as páginas internas:

- Molduras com cor-assinatura (madeira, tropical, neon, dourado, vintage, vintage-paper,
  neon-gradient, holografico, marble, watercolor, paper-craft, industrial,
  minimalista-dark) → cor-assinatura escurecida (`tint(cor, -30)`) para texto/linha em
  fundo branco (ex.: dourado `#d4af37` → ouro escuro; neon `#00f0ff` → ciano escuro).
- Demais (tom "default": nenhuma, floral, gradiente-suave, geometrico, glassmorphism,
  minimal-line…) → `fg` (cor da casa).

Tabela exata de hex fica na implementação, com teste por moldura.

### 2. `src/lib/menuPdfCover.ts` (novo) — capa em canvas

```ts
export async function renderMenuCover(input: {
  style: QrStyle;            // normalizeQrStyle(qr_style)
  restaurantName: string;
  logoUrl?: string;          // pode ser vazio/falhar → capa sem logo
}): Promise<string | null>;  // dataURL PNG, ou null se não der
```

- Canvas A4 a 300 DPI (2480 × 3508 px).
- Fundo: `paintFrameCanvas(ctx, style.frame, style.fg, W, H)` — reuso integral da moldura.
- Aguarda `document.fonts.ready` (com timeout de segurança ~2 s) antes de desenhar texto.
- Logo: `Image` com `crossOrigin="anonymous"`; desenho centralizado no terço superior
  (máx. 40% da largura / 18% da altura, proporção preservada). Falha ao carregar → sem logo.
- Texto (cor de `frameTextColors(style.frame, style.fg)`, fonte `qrFontStack(style.font)`):
  - Nome do restaurante em caixa alta, bold, com quebra de linha automática, centralizado.
  - Filete fino + "CARDÁPIO" em letter-spacing, cor secundária, menor.
- `canvas.toDataURL("image/png")` dentro de `try/catch` (canvas "tainted" por imagem
  cross-origin sem CORS → `null`).
- **Guarda de ambiente:** `getContext("2d")` nulo (jsdom/SSR) → retorna `null` imediatamente.
  É isso que mantém os testes do Operations verdes sem mock de canvas.

### 3. `src/lib/menuPdf.ts` — montagem do PDF

Nova assinatura (limpa: nenhum chamador atual usa os params posicionais de logo/banner):

```ts
export type MenuPdfOptions = {
  coverImage?: string;   // dataURL PNG pronto (renderMenuCover)
  frame?: QrFrame;       // moldura p/ acentos das internas
  fg?: string;           // cor da casa
  logoDataUrl?: string;  // usada SÓ na capa de fallback vetorial
};

export function generateMenuPdf(
  lines: { category: string; lines: MenuLine[] }[],
  restaurantName: string,
  accent: string,
  options?: MenuPdfOptions,
): jsPDF;
```

- **Capa:** com `coverImage` → `addImage(coverImage, "PNG", 0, 0, 210, 297, undefined,
  "FAST")` (mesmo padrão do `qrExport.ts`) e `addPage()`. Sem `coverImage` → capa de
  fallback vetorial: retângulo full-bleed na cor de acento + nome e "CARDÁPIO" em branco
  centralizados (+ logo se vier `logoDataUrl`).
- **Internas:** mantendo `buildMenuLines` como está (produtos disponíveis, ordem de
  categoria, adicionais "+ item — R$ x"):
  - Borda arredondada fina (~0,5 mm) na cor `frameAccent(frame, fg)`, inset ~8 mm —
    a margem de conteúdo (15 mm) fica dentro da borda, sem colisão.
  - Cabeçalho de categoria: caixa alta, bold, ~14 pt, cor de acento + filete fino.
  - Produto: nome bold ~11,5 pt; preço à direita, bold, cor de acento; descrição itálico
    ~9,5 pt cinza; adicionais ~9 pt cinza claro. Espaçamento entre produtos folgado.
  - Quebras de página: lógica atual preservada (categoria precisa de ~30 mm; produto
    ~25 mm), com a área útil encolhida pela borda.
  - **Rodapé (passada final):** percorre as páginas (`setPage`) e grava
    "Nome · Página X de Y" (~8 pt, cinza, centralizado na margem inferior, fora da borda).
- Sem `frame`/`fg` (fallback total): comportamento atual (accent simples), sem borda.

### 4. `src/Operations.tsx` — fluxo do botão

```ts
const handleExportMenuPdf = async () => {
  const style = normalizeQrStyle(qrStyle ?? defaultQrStyle);
  const lines = buildMenuLines(products, categories, menuExtras);
  const cover = await renderMenuCover({ style, restaurantName, logoUrl });
  const pdf = generateMenuPdf(lines, restaurantName, accent, {
    coverImage: cover ?? undefined,
    frame: style.frame,
    fg: style.fg,
    logoDataUrl: cover ? undefined : logoUrl || undefined, // logo só na capa de fallback
  });
  downloadMenuPdf(pdf, `${restaurantName.replace(/\s+/g, "_")}_cardapio.pdf`);
  toast("Cardápio exportado em PDF", "success");
};
```

- O Manager já recebe `qrStyle` e `logoUrl` — sem novos prop-drilling.
- Nome do arquivo e toast inalterados. Sem estado de "exportando" (render é rápido);
  double-click é inofensivo (gera dois downloads).

## Dados / banco

Nenhuma mudança. O estilo já vem de `restaurants.qr_style` (jsonb) via prop `qrStyle`.

## Tratamento de erros e degradação

| Cenário | Comportamento |
| --- | --- |
| `qr_style` ausente/nulo | `normalizeQrStyle` aplica defaults (moldura "nenhuma") → PDF com acento da casa, sem moldura chamativa. |
| Canvas indisponível (jsdom) ou `toDataURL` falha | `renderMenuCover` → `null` → capa vetorial de fallback. Exportar nunca falha. |
| Logo não carrega (CORS/rede) | Capa sem logo (fundo da moldura + texto). |
| Fonte do cartão não carregou | Canvas cai no fallback da pilha CSS (`qrFontStack`). |
| jsPDF `addImage` lançar (imagem corrompida) | `try/catch` ao redor da capa → segue sem imagem de capa. |

## Testes

- **`src/lib/qrFrames.test.ts` (novo):** `frameAccent` devolve cor legível (hex válido)
  para todas as molduras de `QR_FRAME_VALUES`; tom default → `fg`; molduras com
  assinatura → cor própria (diferente de `fg`).
- **`src/lib/menuPdf.test.ts` (novo):**
  - gera PDF com 1 página de capa (fake `coverImage` dataURL 1×1 px) + internas;
  - sem `coverImage` → capa de fallback não lança;
  - muitas categorias → múltiplas páginas, sem exceção;
  - `buildMenuLines` continua filtrando indisponíveis e ordenando (regressão).
  - Obs.: jsPDF em jsdom funciona (não depende de canvas); a capa com `coverImage` fake
    usa `try/catch` do próprio `generateMenuPdf` — o teste cobre o caminho "não lança".
- **`src/Operations.test.tsx`:** o mock de `./lib/menuPdf` continua valendo; adicionar
  mock de `./lib/menuPdfCover` retornando `null` (exercita o fallback) e afirmar que
  `generateMenuPdf` foi chamado com `options.frame`.
- **Verificação manual (dev server já rodando):** exportar o PDF e conferir capa/internas
  em pelo menos 4 molduras (floral, madeira, dourado, neon), quebras de página, rodapé,
  adicionais e nome do arquivo.

## Critérios de aceite

1. Com moldura salva no QR, o PDF sai com a moldura na capa (fundo inteiro) e acentos da
   moldura nas internas — cores coerentes com a prévia do designer.
2. Sem moldura/estilo salvo, o PDF continua sendo gerado (fallback bonito, sem quebrar).
3. Logo aparece na capa quando cadastrado e carrega; ausente/falho, a capa segue válida.
4. Cardápio completo: todas as categorias disponíveis, produtos com preço/descrição/
   adicionais, paginação correta, rodapé "Nome · Página X de Y".
5. Suíte Vitest verde (incl. Operations) e `pnpm format` sem diffs.

## Follow-ups (não agora)

- Banner na capa (passar `bannerUrl` ao Manager).
- Atalho "Exportar PDF do cardápio" no QrStudio.
- Spec do caixa (abertura automática no pagamento, relatórios de abertura/fechamento,
  recibo de sangria/suprimento, recibo no /app/cashier, nome do cliente na nota) — design
  já discutido à parte, a validar/implementar em momento próprio.