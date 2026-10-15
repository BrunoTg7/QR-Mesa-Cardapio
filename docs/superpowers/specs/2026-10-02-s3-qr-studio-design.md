# S3 — Estúdio de QR: Formatos Profissionais de Mesa, Geometria, Molduras e Export em Alta

Data: 2026-10-02  
Status: **aprovado pelo usuário (2026-10-02)** — pronto para implementação  
Roadmap: `anotação`, item 2. Fundação: `2026-10-02-roadmap-s1-s7.md` (T1, T6, T7)

## Objetivo

Transformar a aba "QR Codes das mesas" em um estúdio visual profissional para restaurantes:
suporte aos 4 formatos físicos de exibição em mesa (com destaque para o padrão 10 × 15 cm A6 T-Stand),
geometria dos módulos do QR (quadrados, pontos, fluido), 5 molduras temáticas de mesa,
QR genérico do restaurante para entrada/vitrine/balcão, e um painel **Full Prévia e Exportação**
com downloads individuais em alta resolução (PNG 300 DPI + PDF milimétrico para corte) — corrigindo
o bug de captura de mesas e mantendo o fluxo de impressão em grade 1/4/8 via `window.print()`.

---

## 1. Padrões de Exibição e Regras de Impressão em Restaurantes

Os tamanhos e formatos recomendados para cartões e exibições de QR Code em mesas de restaurantes
dependem diretamente do suporte utilizado e da distância média de leitura do cliente sentado:

### 1.1 Formatos Padrões mais Utilizados

| Formato / Suporte | Dimensão (L × A) | Proporção | Ideal para |
|---|---|---|---|
| **Display de Mesa (T-Stand / Acrílico)** | **10 × 15 cm (A6)** | **2:3** | **O formato mais comum e equilibrado.** Fica perfeitamente visível na mesa sem poluir ou disputar o espaço de pratos, copos e talheres. |
| **Adesivo / Mini Display Quadrado** | **10 × 10 cm** | **1:1** | Mesas pequenas, bistrôs, quiosques ou adesivos aplicados diretamente no canto da mesa ou no jogo americano. |
| **Mini Display L compacto** | **8 × 12 cm** | **2:3** | Balcões de atendimento, praças de alimentação ou mesas reduzidas. |
| **Folha Completa / Cardápio de Mesa** | **15 × 21 cm (A5)** | **148:210** | Quando o estabelecimento deseja incluir instruções detalhadas, regras da casa, credenciais de Wi-Fi e marcas parceiras além do QR. |

### 1.2 Regras Importantes para a Impressão do QR Code

Para garantir que a câmera do celular de qualquer cliente leia o código sem qualquer dificuldade:

1. **Tamanho Mínimo do Bloco do QR Code**:
   - O quadrado impresso do QR Code em si deve ter **no mínimo 3 × 3 cm** (sendo o ideal **4 × 4 cm** para garantir leitura rápida e confiável mesmo em celulares de entrada ou com lentes de menor resolução).
2. **Margem de Respiro (Quiet Zone)**:
   - Mantenha uma margem limpa (sem textos, estampas, vinhetas ou grafismos) de **pelo menos 0,5 cm (5 mm)** ao redor de todo o QR Code.
3. **Contraste Rígido**:
   - Use sempre fundo claro com o código escuro. O padrão de código escuro/preto com fundo branco ou creme atinge a taxa óptica de leitura mais alta em sensores de smartphones.
4. **Acabamento do Material**:
   - Dê preferência por **laminação fosca / papel fosco** se for encapar ou usar display de acrílico. O brilho excessivo da iluminação direta do restaurante (lustres, pendentes e spots de teto) causa reflexo na câmera do celular e impossibilita o foco.

### 1.3 Sugestão de Layout Básico (Distribuição Áurea 30% / 50% / 20%)

Para o formato padrão **10 × 15 cm (A6)** e formatos verticais:

```
┌──────────────────────────────────────────────┐
│  [TOPO - 30%]                                │
│  • Logo ou ícone do restaurante              │
│  • Nome do Restaurante                       │
│  • Frase de chamada:                         │
│    "Acesse nosso Cardápio Digital"           │
├──────────────────────────────────────────────┤
│  [CENTRO - 50%]                              │
│  • Bloco com fundo claro contrastante        │
│  • Margem de respiro (Quiet Zone ≥ 0,5 cm)   │
│  • QR Code em destaque (mínimo 4 × 4 cm)     │
│  • Moldura decorativa nos limites do card    │
├──────────────────────────────────────────────┤
│  [RODAPÉ - 20%]                              │
│  • Identificação da Mesa ("MESA 07")         │
│  • Instrução: "Aponte a câmera do celular"   │
│  • Wi-Fi / Rede da casa ou URL impressa      │
└──────────────────────────────────────────────┘
```

---

## 2. Premissas sobre o estado do código

Conferir **na abertura do ciclo de implementação**:

- [x] A aba QR é extraída para `src/QrStudio.tsx`, mantendo compatibilidade com `Operations.tsx`.
- [x] `QrStyle` em `src/data.ts` estendido com `dots`, `frame` e `displayFormat` com fallback no `normalizeQrStyle`.
- [x] `restaurants.qr_style` é jsonb; o `normalizeRestaurant` faz `normalizeQrStyle(row.qr_style)` com segurança sem quebrar dados antigos.
- [x] `qrcode.react` removido em favor do `qr-code-styling` (com wrapper `<QrStyled>` que atende Estúdio, Ficha do Caixa e MFA).
- [x] Bug do DOM querySelector corrigido: cada card possui identificador estrito por mesa (`qr-card-table-${id}`) impedindo que a exportação capture sempre a primeira mesa.
- [x] `@media print` no `src/index.css` estendido com `print-color-adjust: exact` para `.qr-placemat`.

---

## 3. Escopo

### Entra

1. **Formatos Profissionais de Suporte**: seletor de suporte (`tstand` 10x15, `quadrado` 10x10, `compacto` 8x12, `a5` 15x21).
2. **Card FULL Prévia e Exportação**: o card de prévia deixa de ser um bloco colapsado e passa a ocupar a área de visualização principal com destaque total.
3. **Correção de Exportação por Mesa**: cada mesa da lista ganha botões individuais de download em PNG (300 DPI) e PDF (dimensões milimétricas exatas para gráfica), referenciando seu próprio nó no DOM.
4. **Layout Áureo no Placemat**: distribuição 30% Topo / 50% Centro / 20% Rodapé com Quiet Zone de 0,5cm garantida e bloco branco central contrastante.
5. **Molduras Responsivas SVG**: 5 molduras vetoriais (`solido`, `floral`, `madeira`, `tropical`, `neon`) que preenchem perfeitamente qualquer proporção sem distorção.
6. **QR Genérico (Entrada/Vitrine)**: card com URL da casa (`/cardapio/${slug}`) para uso em balcão/fachada, com exportação individual e fora do print de mesas.
7. **Grade de Impressão Direta (1 / 4 / 8)**: integrada com `window.print()` e suporte A4/A5 para impressão rápida de salão.

### Fica de fora

- Migração nova no banco de dados (`qr_style` já é jsonb flexível).
- Impressão térmica EscPos na cozinha (pertence ao S7).
- Edição vetorial livre no navegador (as 5 molduras são prontas, responsivas e embutidas).

---

## 4. Decisões de Arquitetura

| # | Decisão | Racional |
|---|---|---|
| D1 | `QrStyle` estendido em jsonb, **zero migração** | `qr_style` já é jsonb desde o schema inicial; novas chaves (`dots`, `frame`, `displayFormat`) não quebram leitores legados. |
| D2 | `normalizeQrStyle` com default por campo | Registros antigos recebem `square`, `nenhuma` e `tstand` (10 × 15 cm) sem nunca lançar exceção. |
| D3 | 3 geometrias de pontos (`square`/`dots`/`classy`) | Alinhado ao roadmap; cantos acompanham a geometria para manter a harmonia visual. |
| D4 | Lib `qr-code-styling` no wrapper `<QrStyled>` | Suporta dots, corners, quiet zone e renderização SVG nítida em qualquer escala. |
| D5 | Card "Prévia e Exportação" em modo **FULL** | A prévia é o coração do estúdio; deixá-la comprimida ou colapsada causava usabilidade confusa e bugs visuais. |
| D6 | Correção do Bug de Seleção DOM na Exportação | Antes usava `document.querySelector(".qr-placemat-inner")`, exportando sempre a mesa 01. Agora usa IDs individuais por mesa (`qr-placemat-mesa-${id}`). |
| D7 | Exportação Milimétrica Real para Gráfica (PDF) | jsPDF configurado com as medidas exatas de cada suporte (ex: 100 × 150 mm para T-Stand A6, 100 × 100 mm para quadrado, 80 × 120 mm para display L). |
| D8 | Layout Áureo 30% / 50% / 20% | Garante que o QR Code atinja no mínimo 4 × 4 cm físicos e preserva 0,5 cm de Quiet Zone contra falhas de leitura. |
| D9 | Molduras Responsivas em SVG/CSS embutido | Zero dependência de imagens externas; escalam perfeitamente do mini display ao A5 sem perda de nitidez. |
| D10 | QR Genérico (Vitrine/Entrada) fora do print de mesas | Mantém a grade de impressão 1/4/8 exclusiva para mesas numeradas do salão. |

---

## 5. Modelo de Dados (`src/data.ts`)

```ts
export type QrDots =
  | "square"
  | "dots"
  | "classy"
  | "gradient"
  | "minimal"
  | "rounded"
  | "extra-rounded";
export type QrFrame =
  | "nenhuma"
  | "solido"
  | "floral"
  | "madeira"
  | "tropical"
  | "neon"
  | "dourado"
  | "vintage";
export type QrDisplayFormat = "tstand" | "quadrado" | "compacto" | "a5";

export type QrStyle = {
  fg: string;
  bg: string;
  logo: boolean;
  template: "1" | "4" | "8";
  dots: QrDots;
  frame: QrFrame;
  displayFormat?: QrDisplayFormat;
};

export const defaultQrStyle: QrStyle = {
  fg: "#1e4433",
  bg: "#ffffff",
  logo: true,
  template: "4",
  dots: "square",
  frame: "nenhuma",
  displayFormat: "tstand",
};
```

---

## 6. O Placemat e Molduras (`src/QrFrame.tsx`)

O componente `Placemat` renderiza a estrutura física do card de forma responsiva para cada formato:

- **Layout Quadrado (10 × 10 cm - 1:1)**:
  * Topo: logo ou ícone + Nome do restaurante + **Badge da Mesa ("MESA 04") em grande evidência no topo** sem ser empurrado para fora.
  * Centro: QR Code amplo e limpo com Quiet Zone preservada.
  * Rodapé: instrução direta de leitura ("Aponte a câmera do seu celular") e Wi-Fi opcional.

- **Layout Vertical (10 × 15 cm A6, 8 × 12 cm L, 15 × 21 cm A5)**:
  * Distribuição áurea (30% Topo / 50% Centro / 20% Rodapé) com **Badge da Mesa em destaque no rodapé**.

### As 8 Molduras Temáticas Embutidas:
1. **`nenhuma`**: Minimalista Clean (borda neutra `#e0e5dd`, fundo suave contemporâneo).
2. **`solido`**: Sólido Corporativo (fundo preenchido com a cor primária `fg`, relevo fosco acetinado).
3. **`floral`**: Bistrô Floral (fundo marfim `#fbf7f0`, arabescos botânicos vitorianos ricos e filete duplo de bistrô francês).
4. **`madeira`**: Rústico Madeira (textura nobre de carvalho e nogueira para churrascarias e steakhouse).
5. **`tropical`**: Tropical Sunset (folhagens esmeralda estilizadas com ar de bistrô praiano).
6. **`neon`**: Cyber Neon (fundo dark `#050711` com glow real ciano `#00f0ff` e magenta `#ff007f`, além de HUD sci-fi).
7. **`dourado`**: Ouro Elegance (filetes dourados acetinados para restaurantes finos e alta gastronomia).
8. **`vintage`**: Vintage Retrô (fundo kraft nobre `#f4ece0` com borda recortada de selo postal e cantoneiras de tipografia clássica).

---

## 7. Painel do Estúdio e Impressão Nativa (`src/QrStudio.tsx`)

### Layout Visual e Modelos do QR Code
- **Modelos do QR Code**:
  * **Quadrado Clássico**: módulos e cantos angulares tradicionais.
  * **Matrix de Pontos**: círculos perfeitos com cantos arredondados externos e internos.
  * **Fluido Orgânico**: curvas contínuas elegantes com cantos em gota.
  * **Degradê Vibrante**: transição luminosa de 45º sobre os módulos com cantos arredondados.
  * **Clean Minimal**: módulos delicados e contemporâneos.

### Impressão Nativa Fiel com Marcas de Corte
- Folha de impressão nativa (`.qr-studio-print-sheet`) que imprime diretamente via `window.print()` sem popups ou scripts de terceiros.
- Preserva **100% das molduras, temas, cores e textos**.
- Cada cartão na folha A4/A5 possui **distância de corte e linhas pontilhadas de guilhotina**, garantindo acabamento profissional de gráfica.
  * **Geometria dos Pontos**: Quadrados, Pontos, Fluido.
  * **Moldura**: Nenhuma, Sólido, Floral, Madeira, Tropical, Neon.
  * **Cores e Logo**: Cor do QR, fundo, logo central.
  * **Textos e Wi-Fi**: Frase de chamada customizável e informação de rede da casa.
  * **Grade de Impressão Rápida**: Opções de 1 por A5, 4 por A4, 8 por A4.
- **Card FULL: Prévia e Exportação**:
  * Ocupa a área principal em destaque.
  * Seletor de abas: **Mesas do Salão (X ativas)** e **QR Genérico (Balcão / Vitrine)**.
  * Grade fluida exibindo os cards reais no formato escolhido.
  * Cada card possui seus botões dedicados de **Baixar PNG (300 DPI)** e **Baixar PDF (Corte Gráfico)** com ID exclusivo para exportação sem erros.

---

## 8. Pipeline de Exportação Gráfica (`src/lib/qrExport.ts`)

```ts
export const DISPLAY_FORMAT_DIMENSIONS: Record<
  QrDisplayFormat,
  { widthMm: number; heightMm: number; label: string; ratio: string }
> = {
  tstand: { widthMm: 100, heightMm: 150, label: "Display T-Stand (10 × 15 cm - A6)", ratio: "10/15" },
  quadrado: { widthMm: 100, heightMm: 100, label: "Adesivo Quadrado (10 × 10 cm)", ratio: "1/1" },
  compacto: { widthMm: 80, heightMm: 120, label: "Mini Display L (8 × 12 cm)", ratio: "8/12" },
  a5: { widthMm: 148, heightMm: 210, label: "Folha Completa (15 × 21 cm - A5)", ratio: "148/210" },
};
```

1. **PNG em Alta Resolução**: `modern-screenshot` com `scale: 3` a `4`, gerando imagem nítida de ~2000px a 3000px para gráfica.
2. **PDF com Dimensão Exata**: `jsPDF` instanciado com `[widthMm, heightMm]` exatos do suporte, sem margens indesejadas e com corte limpo.
3. **Resolução de Nó Confiável**: A exportação busca o elemento via ID explícito da mesa (`qr-placemat-mesa-${id}`), eliminando colisões de `document.querySelector`.
4. **Tratamento de CORS**: Se o navegador bloquear o logo por CORS de imagem remota, a exportação retenta automaticamente ocultando o logo para não travar o processo.

---

## 9. Checklist de Verificação

- [x] Formatos de mercado (10x15, 10x10, 8x12, 15x21) suportados no modelo e na UI.
- [x] Layout áureo 30% / 50% / 20% com Quiet Zone (≥ 0,5 cm) e bloco central contrastante.
- [x] Painel FULL de Prévia e Exportação espaçoso e sem colapsos indesejados.
- [x] Bug de seleção de mesa corrigido (cada mesa exporta seu próprio QR e número).
- [x] QR Genérico com visual próprio e fora do print das mesas.
- [x] Grade de impressão 1/4/8 funcional via `window.print()`.
- [x] Tipagem TypeScript estrita sem erros (`npx tsc --noEmit`).
