import type { Order } from "../data";

// S7 — camada A: montagem da comanda de preparo + diálogo do navegador.
// O mesmo conteúdo alimenta a camada B (ESC/POS), então o layout vive aqui
// e vira tanto `<pre>` quanto bytes de impressora térmica.

export type TicketLine = { text: string; bold?: boolean };

export type TicketOptions = { restaurantName: string; paperWidth: 58 | 80 };

// Colunas ESC/POS padrão da fonte A: 80mm = 48, 58mm = 32.
export const ticketColumns = (paperWidth: 58 | 80) => (paperWidth === 58 ? 32 : 48);

const pad2 = (value: number) => String(value).padStart(2, "0");

const fit = (value: string, width: number) =>
  value.length > width ? value.slice(0, width) : value;

// Espaça à direita até `width` — é o que deixa o centro/alinhamento à direita
// batendo em monoespaçado, sem depender de CSS.
const flush = (value: string, width: number) =>
  value + " ".repeat(Math.max(0, width - value.length));

const center = (value: string, width: number) => {
  const text = fit(value, width);
  return flush(" ".repeat(Math.max(0, Math.floor((width - text.length) / 2))) + text, width);
};

const leftRight = (leftText: string, rightText: string, width: number) => {
  const tail = fit(rightText, width);
  const head = fit(leftText, Math.max(0, width - tail.length - 1));
  const gap = Math.max(1, width - head.length - tail.length);
  return flush(head + " ".repeat(gap) + tail, width);
};

const stamp = (value: Date) => ({
  date: `${pad2(value.getDate())}/${pad2(value.getMonth() + 1)}/${value.getFullYear()}`,
  clock: `${pad2(value.getHours())}:${pad2(value.getMinutes())}`,
  seconds: `${pad2(value.getHours())}:${pad2(value.getMinutes())}:${pad2(value.getSeconds())}`,
});

// Conteúdo único das duas camadas (spec: "Conteúdo (igual nas duas camadas)").
export function buildTicket(order: Order, restaurantName: string, columns: number): TicketLine[] {
  const width = columns;
  const when = stamp(new Date(order.createdAt));
  const rule = "-".repeat(width);
  const lines: TicketLine[] = [
    { text: center(restaurantName.toUpperCase() || "COMANDA", width), bold: true },
    { text: center("COMANDA DE PREPARO", width), bold: true },
    { text: center(`${when.date} ${when.seconds}`, width) },
    { text: rule },
    {
      text: leftRight(
        `MESA ${pad2(order.table)} — ${order.name}`.trim(),
        `#${order.id.slice(0, 6)}`,
        width,
      ),
      bold: true,
    },
    { text: rule },
  ];
  for (const item of order.items) {
    lines.push({ text: fit(`${item.quantity}x ${item.name}`, width) });
    const details = [...item.extras, item.doneness ?? ""].filter(Boolean).join(" · ");
    if (details) lines.push({ text: fit(`   + ${details}`, width) });
    if (item.note) lines.push({ text: fit(`   Obs: ${item.note}`, width) });
  }
  lines.push({ text: rule });
  const units = order.items.reduce((sum, item) => sum + item.quantity, 0);
  lines.push({ text: leftRight(`${units} itens`, when.clock, width) });
  return lines;
}

// Preenche o `.ticket-print` oculto do KDS e abre o diálogo do navegador.
// Mesmo molde do `printing-table` do QR (D6): classe no body → print →
// remove a classe no `afterprint`.

const PAGE_RULE_ID = "ticket-print-page-rule";

let pendingEnd: (() => void) | null = null;
let safetyTimer = 0;

// Encerra uma emissão anterior que não recebeu `afterprint` (diálogo fechado
// por atalho, aba em background). Sem isso a regra `@page` sem margem ficaria
// viva e estragaria a próxima impressão da ficha do QR.
function endTicketPrint(): void {
  if (!pendingEnd) return;
  const end = pendingEnd;
  pendingEnd = null;
  end();
}

// Sem margem e na largura do rolo: a margem padrão do navegador (≈10mm) corta
// a comanda em 80mm de papel. `appendChild` reposiciona a regra no fim do
// <head>, porque uma `@page` do QR impressa antes tem a mesma especificidade
// e venceria por ordem de fonte.
function setTicketPageRule(paperWidth: 58 | 80): void {
  let rule = document.getElementById(PAGE_RULE_ID) as HTMLStyleElement | null;
  if (!rule) {
    rule = document.createElement("style");
    rule.id = PAGE_RULE_ID;
  }
  rule.textContent = `@page { size: ${paperWidth}mm auto; margin: 0; }`;
  document.head.appendChild(rule);
}

export function printTicket(order: Order, options: TicketOptions): string | null {
  const host = document.querySelector<HTMLElement>(".ticket-print");
  if (!host) return "Não foi possível montar a comanda para impressão.";
  endTicketPrint();

  const lines = buildTicket(order, options.restaurantName, ticketColumns(options.paperWidth));
  host.dataset.paper = String(options.paperWidth);
  const fragment = document.createDocumentFragment();
  lines.forEach((line, index) => {
    const node = document.createElement(line.bold ? "strong" : "span");
    node.textContent = index === lines.length - 1 ? line.text : `${line.text}\n`;
    fragment.appendChild(node);
  });
  host.replaceChildren(fragment);

  setTicketPageRule(options.paperWidth);

  const end = () => {
    document.body.classList.remove("printing-ticket");
    document.getElementById(PAGE_RULE_ID)?.remove();
    window.clearTimeout(safetyTimer);
    window.removeEventListener("afterprint", end);
    if (pendingEnd === end) pendingEnd = null;
  };
  pendingEnd = end;
  window.addEventListener("afterprint", end, { once: true });
  safetyTimer = window.setTimeout(endTicketPrint, 60_000);

  document.body.classList.add("printing-ticket");
  try {
    window.print();
  } catch {
    endTicketPrint();
    return "Não foi possível abrir a impressão neste navegador.";
  }
  return null;
}
