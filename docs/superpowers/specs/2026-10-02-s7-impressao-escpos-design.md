# S7 — Impressão de comanda térmica (diálogo + ESC/POS direto)

Data: 2026-10-02
Status: design aprovado em 3 blocos + self-review pendente
Roadmap: `anotação` — "2. Impressão Automática Térmica (Spooler / EscPos)"
Fundação: `2026-10-02-roadmap-s1-s7.md` (T5, T6, T7 + incerteza **EscPos
viável?** — RESOLVIDA neste ciclo, ver Pesquisa)

## Objetivo

Emitir a comanda de preparo da cozinha em impressora térmica, em duas camadas:

- **A — diálogo do navegador** (universal): layout de comanda 58/80mm +
  `window.print()` — funciona hoje em qualquer máquina com impressora
  instalada no sistema.
- **B — ESC/POS direto** (opcional): bytes crus via WebUSB/Web Serial em
  Chrome/Edge desktop — emissão sem diálogo e **impressão automática** quando
  um pedido chega.

Preferências (largura do papel, auto-print) ficam no restaurante
(`print_settings jsonb`, migração `10_impressao.sql`).

## Pesquisa — "EscPos viável no navegador?" (incerteza da fundação)

**Resposta: sim, em camadas.** Concluída em 2026-10-02:

| Camada | Mecanismo | Alcance | Limite |
|---|---|---|---|
| A | Layout + `window.print()` | Todos os navegadores, desktop/mobile, impressora via driver do sistema | Não é automática (1 clique no diálogo) |
| B | WebUSB / Web Serial + encoder ESC/POS | Chrome/Edge desktop, HTTPS/localhost, pareamento por chooser | Sem Safari/Firefox/mobile; Windows pode bloquear WebUSB (driver `usbprint.sys`) → Web Serial (chips CH340/CP2102) é o fallback; libs existentes: `escpos-buffer`, `universal-thermal-printer`, `esc-pos-encoder` |
| C (rede porta 9100) | Navegador não abre TCP cru | — | Exigiria bridge local/extensão ou API HTTP da Epson (mixed content/CORS em SaaS HTTPS) — **fora do S7** (D15) |

A resposta **não mudou a forma do produto** além de definir o híbrido A+B
aprovado pelo usuário (D1).

## Premissas sobre o estado do código

Conferido por leitura de código em 2026-10-02; reconfirmar na abertura da
implementação.

- [x] `Kitchen` (KDS) fica em `Operations.tsx`: colunas `received/preparing/ready`,
      cartões com itens/extras/ponto/obs e botões de status; `Heading action` é
      hoje o chip "Atualizações em tempo real"
- [x] KDS recebe `panel.orders` (**banco**) — pedidos do QR demo (locais em
      `mesa-demo-orders`) **não** aparecem no KDS; para testar é preciso um
      pedido no banco (preview do painel ou QR real)
- [x] Padrão de impressão existente: `document.body.classList.add("printing-table")`
      → `window.print()` → remove a classe; elemento oculto `.table-print` no QR
      (Operations) revelado pelo bloco `@media print` em `index.css`
- [x] `@media print` global esconde `.sidebar, header, .print:hidden, button` e
      usa o truque `visibility` com `#root` — novo CSS de comanda deve seguir o
      mesmo molde (`body.printing-ticket`) **sem alterar** o do QR
- [x] Restaurant vem de `membership.restaurant` (`normalizeRestaurant` em
      `auth.ts` com fallback para banco antigo) — coluna nova entra no tipo
      `Restaurant` + normalização (mesmo padrão de `description`/`qr_style`)
- [x] `realdata.ts` tem `updateRestaurantBrand`/`updateRestaurantProfile` como
      padrão de escrita em `restaurants`
- [x] App passa `restaurantName` ao `Kitchen`; demais props (`orders`, `onUpdate`)
      já existem
- [x] `Order` tem `id, table, name, phone, items (quantity, name, extras,
      doneness, note), status, createdAt`
- [x] Banco hoje tem só migrações `01`-`03` em disco (04-09 são specs
      aprovados); ordem de implementação S1→S7 garante `10` por último
- [x] Rodada de ordem: S7 é o último ciclo de spec — implementação segue
      S1→S7

## Escopo

### Entra

1. Migração `10_impressao.sql` — `restaurants.print_settings jsonb`.
2. `src/lib/print.ts` (novo) — montagem da comanda + diálogo (camada A).
3. `src/lib/printer.ts` (novo) — encoder + transporte WebUSB/Web Serial +
   estado de conexão (camada B).
4. KDS: modal "Impressora", botão "Imprimir" por cartão, auto-print.
5. `Restaurant.print_settings` no tipo + normalização; `updatePrintSettings`.
6. Item no `PUBLICACAO.md`.

### Fica de fora

- Cupom de fechamento no Caixa (roadmap manda na praça de preparo)
- Bridge de rede/porta 9100, extensão de navegador, ePOS HTTP da Epson (D15)
- Impressão em mobile/Safari/Firefox via camada B (ficam só com a A)
- Gating por plano da impressão (T5/T7: nenhum CTA novo aqui)
- Auto-print configurável por status/horário, fila de reimpressão
- Vitest (T6)

## Decisões

| # | Decisão | Racional |
|---|---|---|
| D1 | **Híbrido A+B** | [DECISÃO] usuário — base universal (A) + automação real em Chromium (B); nada fica bloqueado |
| D2 | Botão por pedido **+** auto-print só quando conectada | [DECISÃO] usuário — manual sempre funciona; automático é bônus de quem tem hardware |
| D3 | Só cozinha (KDS) | [DECISÃO] usuário — "praça de preparo" da roadmap |
| D4 | `print_settings jsonb` em `restaurants` (migração `10`) | [DECISÃO] usuário — padrão T1 (theme/qr_style), vale pra qualquer navegador da casa |
| D5 | Encoder `@point-of-sale/receipt-printer-encoder` + transporte próprio fino (WebUSB **e** Web Serial) | Encoder leve sem transporte embutido (sucessor mantido do `esc-pos-encoder`, tipado); Web Serial é o fallback do bloqueio de driver do Windows; ~80 linhas próprias evitam peso de lib all-in-one |
| D6 | Camada A segue o molde `body.printing-ticket` + elemento oculto, **portado para o `body`** | Mesmo padrão do print do QR (`createPortal`, igual à ficha `.table-print`) — sem tocar no CSS existente do QR |
| D7 | Sem WebUSB nem Web Serial → camada B oculta + nota explicativa | Safari/Firefox/mobile não são suportados; degradar para A em vez de erro |
| D8 | Auto-print por diff de ids `received` **após a montagem** (não imprime backlog) | Evita catar pedidos antigos ao abrir o KDS; toggle salvo, sem toast na emissão automática |
| D9 | Botão "Imprimir": conectada → ESC/POS senão → diálogo | Um só botão, camada escolhida pelo estado — sem duplicar UI |
| D10 | Comandos mínimos (init, texto, negrito, tamanho, feed) + corte com **fallback** | Modelos variam; sem corte em vez de erro de impressão |
| D11 | `updatePrintSettings(restaurantId, settings)` em `realdata.ts` | Mesmo molde de `updateRestaurantBrand` |
| D12 | Sem gating por plano | T5/T7 — nenhum CTA de venda criado neste S |
| D13 | Cupom do caixa fora | D3 |
| D14 | Sem vitest | T6 |
| D15 | Camada C (rede/bridge/ePOS) fora | Pesquisa: exigiria infra fora do SaaS puro (ver Pesquisa) |
| D16 | Comanda em **fluxo normal** (`display:none` no `#root`) + `@page { size: ${w}mm auto; margin: 0 }` injetado | `position: fixed` + `overflow: hidden` cortaria comanda longa na altura da viewport; a margem padrão do navegador (~10mm) cortaria 80mm de papel lateralmente. Verificação: 48 col × 7pt cabe em 74mm úteis com folga de 2,6–2,9mm em qualquer métrica monoespaçada comum |

## Modelo de dados

### Migração `supabase/10_impressao.sql`

Idempotente (estilo `03`), Dashboard → SQL Editor. Item novo no
`PUBLICACAO.md`. Ordem: executa depois da `09`.

```sql
alter table public.restaurants
  add column if not exists print_settings jsonb not null
  default '{"paperWidth": 80, "autoPrint": false}'::jsonb;
```

Sem policy nova (coluna herda as regras de `restaurants`).

### Tipos e persistência (front)

```ts
// data.ts
export type PrintSettings = { paperWidth: 58 | 80; autoPrint: boolean };
export const DEFAULT_PRINT_SETTINGS: PrintSettings = { paperWidth: 80, autoPrint: false };
```

- `Restaurant.print_settings: PrintSettings | null` + normalização em
  `normalizeRestaurant` (fallback `null` → default no consumo — banco antigo
  não quebra, mesmo molde das colunas do 03)
- `updatePrintSettings(restaurantId, settings)` → `update print_settings` em
  `restaurants` → retorna `string | null`
- Consumo no KDS: `printSettings = restaurant.print_settings ?? DEFAULT_PRINT_SETTINGS`

## Camada A — diálogo (`src/lib/print.ts`)

- `printTicket(order, { restaurantName, paperWidth })`:
  1. Preenche um elemento `.ticket-print` (renderizado oculto, portado para o
     `document.body` com `createPortal` — mesmo molde da ficha `.table-print`)
  2. Injeta uma `<style id="ticket-print-page-rule">` com
     `@page { size: ${paperWidth}mm auto; margin: 0 }`
  3. `document.body.classList.add("printing-ticket")` → `window.print()` →
     remove a classe e a regra `@page` (mesmo molde do `printing-table` do QR)
- CSS novo em `index.css`, **dentro do `@media print` existente**:
  `body.printing-ticket #root { display: none }` + `.ticket-print` em fluxo
  normal (`display: block`, `margin: 0 auto`, largura do papel 58/80mm
  centralizada) — **sem mexer** nas regras do `.table-print`
- **D16 — por que não `position: fixed; inset: 0`**: com `#root` fora do
  fluxo e a comanda em ordem normal, uma comanda longa quebra em várias
  folhas; com `fixed` + `overflow: hidden` ela seria cortada na altura da
  viewport. A largura exata e a margem zero vêm do `@page`, não do
  posicionamento. `body { min-width: 320px }` da UI é neutralizado com
  `body.printing-ticket { min-width: 0 }` (320px = 84,7mm > papel de 80mm).
- Layout monoespaçado; conteúdo igual ao da camada B (ver Conteúdo)

## Camada B — ESC/POS (`src/lib/printer.ts`)

- **Suporte**: `typeof navigator.usb !== "undefined" || "serial" in navigator`
  — sem suporte, `connect()` não expõe UI (D7)
- **Transporte próprio** (~80 linhas):
  - WebUSB: `requestDevice` (chooser) → `open` → `claimInterface` →
    `transferOut` de bytes; reconexão via `navigator.usb.getDevices()` na
    montagem se já autorizado
  - Web Serial: `requestPort` → `open({ baudRate: 9600 })` → `write`
  - Fallback escolhido pelo usuário no modal (USB primeiro, Serial como
    alternativa para chips CH340/CP2102 / bloqueio de driver no Windows)
- **Encoder**: `@point-of-sale/receipt-printer-encoder` — `align`, `bold`,
  `size`, `text`/`line`, `newline` (feed), `cut` (try/catch → segue sem
  corte, D10)
- **API**: `connectUsb() / connectSerial() / disconnect() / print(bytes)` +
  `getState(): { status: "disconnected" | "connected" | "error", label?: string }`
- Estado em módulo (memória da sessão); não persiste dispositivo além da
  autorização do navegador
- Erros viram `string` (padrão do projeto) → toast no KDS

## KDS — UI (`Operations.tsx` + `App.tsx`)

### Modal "Impressora" (no `Heading action` do KDS)

- Botão `Printer` "Impressora" ao lado do chip de realtime
- Estado: "Não conectada" / "Conectada ✓ — {label}"
- Se camada B suportada: botões "Conectar (USB)" e "Conectar (Serial)" +
  "Desconectar"; se não: nota "Impressão direta disponível só em Chrome/Edge
  (desktop)"
- Segmented control 58mm / 80mm → salva `paperWidth`
- Toggle "Imprimir automático ao chegar pedido" → salva `autoPrint`;
  **desabilitado com dica** quando desconectada
- Toda mudança chama `onPrintSettings(next)` (App → `updatePrintSettings` →
  `notify`)

### Botão "Imprimir" por cartão

- Secundário, embaixo dos botões de status
- `connected` → `printer.print(ticketEscpos(...))`; senão → `printTicket(...)`
  (camada A)
- Toast: "Comanda enviada para a impressora" / "Comanda aberta para impressão"
  / erro

### Auto-print

- Ref com os ids `received` conhecidos; inicializa **na montagem** com os
  atuais (D8)
- Diff: id novo `received` + `autoPrint` + `connected` → emite
  `ticketEscpos` sem toast

### Conteúdo (igual nas duas camadas)

```
        NOME DO RESTAURANTE
        COMANDA DE PREPARO
     02/10/2026 14:32:05
------------------------------
MESA 07 — Ana            #a1b2c3
------------------------------
2x Burger da Casa
   + Bacon extra · Ao ponto
1x Limonada da Casa
   Obs: Sem gelo
------------------------------
3 itens                 14:32
```

- 80mm padrão; 58mm reduz margens/padding (camada A) e largura de linha
  (camada B)

### Wiring (`App.tsx`)

- `<Kitchen … printSettings={…} onPrintSettings={…} />` (novo), molde dos
  demais handlers (`notify` + reload da membership quando mudar)

## Fluxo de dados

```
restaurants.print_settings (jsonb, migração 10)
        ▲ updatePrintSettings               │ fetch via membership
        │                                   ▼
   App ───────────────────────────► Kitchen (KDS)
                                        │
        botão "Imprimir" ───────────────┤
        auto-print (diff received) ─────┤
                                        ▼
                     conectada? ── sim ─► lib/printer.ts (ESC/POS → WebUSB/Serial)
                          │
                          não
                          ▼
                     lib/print.ts (elemento oculto → window.print())
```

## Erros e edge cases

| Caso | Comportamento |
|---|---|
| Sem WebUSB/Web Serial (Safari/Firefox/mobile) | Conexão oculta, só camada A; nota explicativa no modal |
| Windows bloqueia WebUSB (`usbprint.sys`) | Modal oferece Conectar (Serial); mensagem orienta driver WinUSB (Zadig) como último recurso |
| Impressora offline/rejeitada no meio da escrita | `string` de erro → toast; UI segue (nenhum estado corrompido) |
| Modelo sem suporte a corte | `cut` em try/catch → imprime sem corte (D10) |
| KDS abre com pedidos antigos | Auto-print **não** emite backlog (ref inicializado na montagem, D8) |
| Dois KDS abertos com auto-print | Duplica emissão — toggle é por navegador, aceito e documentado |
| `print_settings` ausente (banco antigo) | Normalização `null` → default `{80, false}` |
| Falha ao salvar preferência | `notify` de erro (padrão); estado local volta ao valor anterior |
| Demo sem banco | KDS vazio (premissa); camada A testável com qualquer pedido no banco do painel |
| Print do QR | Regras do `.table-print` intactas — novo bloco usa `printing-ticket`/`.ticket-print` (verificação nº 2) |
| Papel trocado 80→58 | Vale para as próximas emissões; nada de estado em papel |

## Riscos

1. **Fricção de hardware da camada B** (driver Windows, modelos) → camada A é
   a base garantida; mensagens orientando no modal — verificações 3-6
2. **CSS de impressão quebrar o QR** → bloco novo isolado (`printing-ticket`) —
   verificação 2
3. **Auto-print indisponível "silencioso"** → toggle desabilitado com dica
   quando desconectada — verificação 8
4. **Dependência de S1/S6 na ordem** → implementação por ordem; este spec é o
   último

## Verificação

Automatizado (D14): `npx tsc --noEmit` + `pnpm format` + `pnpm build`.

Manual (dev server em `$PORT`, com pedidos no KDS):

1. KDS → Imprimir (sem impressora) → diálogo abre com comanda 80mm (só
   comanda; app oculto; mesa, itens, extras, obs)
2. Papel 58mm → layout estreito; impressão do QR (ficha) continua igual
3. Chrome desktop → Conectar (USB) → chooser → "Conectada ✓ — {label}"
4. Com conectada → Imprimir → sai direto (sem diálogo) + toast de sucesso
5. Conectar (Serial) → funciona como alternativa (ou aviso claro quando só USB
   for suportado)
6. Safari/Firefox/mobile → sem botões de conexão, só camada A, nota visível
7. Auto ON + conectada → novo pedido no KDS emite sozinho (sem toast)
8. Auto OFF ou desconectada → nada automático; toggle desabilitado com dica
   quando desconectada
9. Mudou papel/auto → recarrega página → preferências preservadas (SQL)
10. Erro de impressão (impressora desconectada) → toast amigável, sem crash
11. Dois KDS um ao lado do outro → comportamento documentado (auto duplica)
12. `tsc` + `format` + `build` verdes

## Checklist de implementação

- [x] `supabase/10_impressao.sql` (coluna + default)
- [x] `PUBLICACAO.md` — item da migração 10
- [x] `package.json` — dependência `@point-of-sale/receipt-printer-encoder`
- [x] `src/data.ts` — `PrintSettings` + `DEFAULT_PRINT_SETTINGS`
- [x] `src/lib/auth.ts` — `Restaurant.print_settings` + normalização
- [x] `src/lib/realdata.ts` — `updatePrintSettings`
- [x] `src/lib/print.ts` — camada A (montagem + `@page` injetado + diálogo)
- [x] `src/lib/printer.ts` — camada B (transporte USB/Serial + encoder + estado)
- [x] `src/index.css` — bloco `printing-ticket` / `.ticket-print` no
      `@media print` (fluxo normal + `min-width: 0`, sem tocar no do QR)
- [x] `src/Operations.tsx` — modal Impressora, botão por cartão, auto-print,
      elemento `.ticket-print` portado para o `body`
- [x] `src/App.tsx` — props de `printSettings`/`onPrintSettings` no `Kitchen`
- [x] `tsc` + `format` + `build` (checklist manual 1-12 segue para revisão com
      hardware/navegador reais — D14 não cobre automação)

## Fora deste spec

Decisões compartilhadas: `2026-10-02-roadmap-s1-s7.md` (T5, T6, T7).

**Fim dos specs S1-S7** — próximo passo: implementar na ordem S1 → S7,
revalidando as "Premissas" de cada spec na abertura do ciclo.
