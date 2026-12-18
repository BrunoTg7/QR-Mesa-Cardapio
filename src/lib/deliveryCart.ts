// Carrinho do delivery/retirada (Fase 3, item 6).
//
// O carrinho do cliente é PERSISTENTE: vive no localStorage do navegador,
// por restaurante, e sobrevive a recarregar a página (ou fechar a aba no
// meio do pedido). A chave leva o id da loja para o carrinho de uma loja
// nunca vazar para a outra.
//
// Regras:
//   - o carrinho guarda o que o cliente ESCOLHEU (produto, quantidade,
//     adicionais, observação) — nunca o preço final;
//   - o preço gravado aqui é só para a pré-visualização; o servidor
//     recalcula tudo pelo catálogo no momento do pedido (preço/total
//     recalculados no servidor);
//   - adicional entra por LABEL (o front do cardápio público só conhece o
//     catálogo simples); o id real do adicional é resolvido na hora de
//     enviar, pelo catálogo que veio do banco.

export type DeliveryCartItem = {
  /** id da linha: mesmo produto + mesmos adicionais + mesma observação = mesma linha. */
  id: string;
  productId: string;
  name: string;
  /** Preço unitário do produto (reais) — só para pré-visualização. */
  price: number;
  quantity: number;
  note: string;
  /** Labels dos adicionais escolhidos. */
  extras: string[];
  /** Soma dos adicionais (unitário, reais) — só para pré-visualização. */
  extrasPrice: number;
};

export const deliveryCartStorageKey = (restaurantId: string) =>
  `qrmesa:delivery-cart:${restaurantId}`;

const MAX_ITEMS = 50;

// browsers sem localStorage (aba anônima em modo estrito, SSR) não quebram a
// página: o carrinho simplesmente não persiste.
function storage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Id estável da linha: produto + adicionais + observação (ordem dos extras não conta). */
export function deliveryLineId(productId: string, extras: string[], note: string): string {
  const key = [productId, [...extras].sort().join("|"), note.trim().toLowerCase()].join("::");
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) | 0;
  }
  return `l${(hash >>> 0).toString(36)}`;
}

export function loadDeliveryCart(restaurantId: string): DeliveryCartItem[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(deliveryCartStorageKey(restaurantId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isDeliveryCartItem).slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

export function saveDeliveryCart(restaurantId: string, items: DeliveryCartItem[]): void {
  const store = storage();
  if (!store) return;
  try {
    if (!items.length) {
      store.removeItem(deliveryCartStorageKey(restaurantId));
      return;
    }
    store.setItem(deliveryCartStorageKey(restaurantId), JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    // cota cheia / modo privativo: o carrinho continua em memória
  }
}

export function clearDeliveryCart(restaurantId: string): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(deliveryCartStorageKey(restaurantId));
  } catch {
    /* sem storage não há o que limpar */
  }
}

function isDeliveryCartItem(value: unknown): value is DeliveryCartItem {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<DeliveryCartItem>;
  return (
    typeof row.id === "string" &&
    typeof row.productId === "string" &&
    typeof row.name === "string" &&
    typeof row.price === "number" &&
    Number.isFinite(row.price) &&
    typeof row.quantity === "number" &&
    Number.isFinite(row.quantity) &&
    row.quantity > 0 &&
    typeof row.note === "string" &&
    Array.isArray(row.extras) &&
    row.extras.every((label) => typeof label === "string") &&
    typeof row.extrasPrice === "number" &&
    Number.isFinite(row.extrasPrice)
  );
}

/**
 * Adiciona uma linha ao carrinho. Se a MESMA combinação (produto +
 * adicionais + observação) já existe, soma a quantidade em vez de duplicar.
 */
export function addDeliveryItem(
  cart: DeliveryCartItem[],
  item: Omit<DeliveryCartItem, "id"> & { id?: string },
): DeliveryCartItem[] {
  const id = item.id ?? deliveryLineId(item.productId, item.extras, item.note);
  const existing = cart.findIndex((row) => row.id === id);
  if (existing < 0) {
    if (cart.length >= MAX_ITEMS) return cart;
    return [...cart, { ...item, id, quantity: Math.min(99, Math.max(1, item.quantity)) }];
  }
  return cart.map((row, position) =>
    position === existing ? { ...row, quantity: Math.min(99, row.quantity + item.quantity) } : row,
  );
}

export function changeDeliveryQuantity(
  cart: DeliveryCartItem[],
  id: string,
  delta: number,
): DeliveryCartItem[] {
  return cart
    .map((row) =>
      row.id === id ? { ...row, quantity: Math.min(99, Math.max(0, row.quantity + delta)) } : row,
    )
    .filter((row) => row.quantity > 0);
}

export function removeDeliveryItem(cart: DeliveryCartItem[], id: string): DeliveryCartItem[] {
  return cart.filter((row) => row.id !== id);
}

/** Total unitário de uma linha (produto + adicionais). */
export function deliveryLineTotal(item: DeliveryCartItem): number {
  return (item.price + item.extrasPrice) * item.quantity;
}

/** Subtotal do carrinho (reais) — pré-visualização; o servidor recalcula. */
export function deliveryCartTotal(cart: DeliveryCartItem[]): number {
  return cart.reduce((sum, item) => sum + deliveryLineTotal(item), 0);
}

/** Quantidade total de itens (soma das quantidades). */
export function deliveryCartCount(cart: DeliveryCartItem[]): number {
  return cart.reduce((sum, item) => sum + item.quantity, 0);
}
