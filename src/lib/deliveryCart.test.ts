// Carrinho persistente do delivery (Fase 3, item 6). O carrinho vive no
// localStorage por loja: recarregar a página não perde o que o cliente já
// escolheu, e o carrinho de uma loja não vaza para a outra.
import { afterEach, describe, expect, it } from "vitest";
import {
  addDeliveryItem,
  changeDeliveryQuantity,
  clearDeliveryCart,
  deliveryCartCount,
  deliveryCartTotal,
  deliveryLineId,
  loadDeliveryCart,
  removeDeliveryItem,
  saveDeliveryCart,
  type DeliveryCartItem,
} from "./deliveryCart";

const item = (over: Partial<DeliveryCartItem> = {}): Omit<DeliveryCartItem, "id"> => ({
  productId: "p1",
  name: "X-Burger",
  price: 30,
  quantity: 1,
  note: "",
  extras: [],
  extrasPrice: 0,
  ...over,
});

afterEach(() => {
  window.localStorage.clear();
});

describe("deliveryCart — persistência", () => {
  it("salva e lê o carrinho da loja", () => {
    const cart = [addDeliveryItem([], item())[0]];
    saveDeliveryCart("loja-a", cart);
    expect(loadDeliveryCart("loja-a")).toEqual(cart);
  });

  it("cada loja tem o seu carrinho", () => {
    saveDeliveryCart("loja-a", [addDeliveryItem([], item())[0]]);
    saveDeliveryCart("loja-b", [addDeliveryItem([], item({ name: "Batata" }))[0]]);
    expect(loadDeliveryCart("loja-a")[0].name).toBe("X-Burger");
    expect(loadDeliveryCart("loja-b")[0].name).toBe("Batata");
  });

  it("carrinho vazio some do storage", () => {
    saveDeliveryCart("loja-a", [addDeliveryItem([], item())[0]]);
    clearDeliveryCart("loja-a");
    expect(loadDeliveryCart("loja-a")).toEqual([]);
  });

  it("lixo no storage não derruba a página", () => {
    window.localStorage.setItem("qrmesa:delivery-cart:loja-a", "{quebrado");
    expect(loadDeliveryCart("loja-a")).toEqual([]);
  });

  it("item corrompido no storage é ignorado", () => {
    const valid = { ...item(), id: "l1" };
    window.localStorage.setItem(
      "qrmesa:delivery-cart:loja-a",
      JSON.stringify([{ id: "x", productId: "p1" }, valid]),
    );
    expect(loadDeliveryCart("loja-a")).toEqual([valid]);
  });
});

describe("deliveryCart — linhas", () => {
  it("mesma combinação soma a quantidade em vez de duplicar", () => {
    const first = addDeliveryItem([], item());
    const second = addDeliveryItem(first, item());
    expect(second).toHaveLength(1);
    expect(second[0].quantity).toBe(2);
  });

  it("observação diferente vira outra linha", () => {
    const first = addDeliveryItem([], item({ note: "sem cebola" }));
    const second = addDeliveryItem(first, item({ note: "bem passado" }));
    expect(second).toHaveLength(2);
  });

  it("adicional diferente vira outra linha", () => {
    const first = addDeliveryItem([], item({ extras: ["Bacon"], extrasPrice: 6 }));
    const second = addDeliveryItem(first, item({ extras: ["Molho"], extrasPrice: 3 }));
    expect(second).toHaveLength(2);
  });

  it("a ordem dos adicionais não muda a linha", () => {
    const idA = deliveryLineId("p1", ["Bacon", "Molho"], "");
    const idB = deliveryLineId("p1", ["Molho", "Bacon"], "");
    expect(idA).toBe(idB);
  });

  it("muda a quantidade e remove a linha que zera", () => {
    const cart = addDeliveryItem([], item({ quantity: 2 }));
    expect(changeDeliveryQuantity(cart, cart[0].id, -1)[0].quantity).toBe(1);
    expect(changeDeliveryQuantity(cart, cart[0].id, -2)).toHaveLength(0);
  });

  it("remove a linha pelo id", () => {
    const cart = addDeliveryItem([], item());
    expect(removeDeliveryItem(cart, cart[0].id)).toHaveLength(0);
  });
});

describe("deliveryCart — totais", () => {
  it("soma produto + adicionais × quantidade", () => {
    const cart = addDeliveryItem([], item({ quantity: 2, extras: ["Bacon"], extrasPrice: 6 }));
    expect(deliveryCartTotal(cart)).toBe(72);
    expect(deliveryCartCount(cart)).toBe(2);
  });

  it("carrinho vazio vale zero", () => {
    expect(deliveryCartTotal([])).toBe(0);
    expect(deliveryCartCount([])).toBe(0);
  });
});
