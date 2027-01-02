import { describe, expect, it } from "vitest";
import {
  computeRecipeCost,
  computeTableExtras,
  type Ingredient,
  type RecipeItem,
} from "./restaurantOps";

describe("computeTableExtras", () => {
  it("calcula taxa de serviço de 10% e couvert multiplicado por pessoas", () => {
    const result = computeTableExtras({
      subtotal: 200,
      serviceFeePct: 10,
      couvertAmount: 15,
      peopleCount: 3,
    });
    expect(result).toEqual({ serviceFee: 20, couvert: 45, total: 265 });
  });

  it("permite desativar taxa de serviço ou couvert individualmente", () => {
    const result = computeTableExtras({
      subtotal: 120,
      serviceFeePct: 10,
      couvertAmount: 10,
      includeServiceFee: false,
      includeCouvert: false,
      peopleCount: 4,
    });
    expect(result).toEqual({ serviceFee: 0, couvert: 0, total: 120 });
  });

  it("limita taxa de serviço em 30% e ignora valores negativos", () => {
    const result = computeTableExtras({
      subtotal: 100,
      serviceFeePct: 50,
      couvertAmount: -5,
      peopleCount: 0,
    });
    expect(result).toEqual({ serviceFee: 30, couvert: 0, total: 130 });
  });
});

describe("computeRecipeCost", () => {
  const ingredients: Ingredient[] = [
    {
      id: "ing-carne",
      restaurantId: "r1",
      name: "Blend 180g",
      unit: "g",
      stockQty: 1000,
      minStock: 200,
      costPerUnit: 0.05,
    },
    {
      id: "ing-pao",
      restaurantId: "r1",
      name: "Pão brioche",
      unit: "un",
      stockQty: 50,
      minStock: 10,
      costPerUnit: 2.1,
    },
  ];

  const recipes: RecipeItem[] = [
    { productId: "p1", ingredientId: "ing-carne", qtyPerUnit: 180 },
    { productId: "p1", ingredientId: "ing-pao", qtyPerUnit: 1 },
    { productId: "p2", ingredientId: "ing-pao", qtyPerUnit: 2 },
  ];

  it("soma o CMV unitário apenas do produto selecionado", () => {
    expect(computeRecipeCost(recipes, ingredients, "p1")).toBe(11.1);
    expect(computeRecipeCost(recipes, ingredients, "p2")).toBe(4.2);
  });

  it("retorna 0 quando o produto não tem ficha técnica", () => {
    expect(computeRecipeCost(recipes, ingredients, "inexistente")).toBe(0);
  });
});
