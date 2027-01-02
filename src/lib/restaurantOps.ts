// Operações avançadas de restaurante (migração 45):
//   1. Salão: taxa de serviço (%), couvert artístico e transferir/juntar mesas;
//   2. Delivery: cadastro de entregadores/motoboys e atribuição por pedido;
//   3. Estoque por ficha técnica: insumos e receitas por produto.
import { supabase } from "./backend";

export type SalonFees = {
  serviceFeePct: number;
  couvertAmount: number;
};

export type DeliveryDriver = {
  id: string;
  restaurantId: string;
  name: string;
  phone: string;
  vehicle: string;
  feePerDeliveryCents: number;
  active: boolean;
};

export type IngredientUnit = "un" | "g" | "kg" | "ml" | "l";

export type Ingredient = {
  id: string;
  restaurantId: string;
  name: string;
  unit: IngredientUnit;
  stockQty: number;
  minStock: number;
  costPerUnit: number;
};

export type RecipeItem = {
  productId: string;
  ingredientId: string;
  qtyPerUnit: number;
};

/** Calcula taxa de serviço (%), couvert e total final da mesa. */
export function computeTableExtras(input: {
  subtotal: number;
  serviceFeePct: number;
  couvertAmount: number;
  includeServiceFee?: boolean;
  includeCouvert?: boolean;
  peopleCount?: number;
}): { serviceFee: number; couvert: number; total: number } {
  const subtotal = Math.max(0, Number.isFinite(input.subtotal) ? input.subtotal : 0);
  const pct = Math.max(0, Math.min(30, Number.isFinite(input.serviceFeePct) ? input.serviceFeePct : 0));
  const couvertUnit = Math.max(0, Number.isFinite(input.couvertAmount) ? input.couvertAmount : 0);
  const people = Math.max(1, Math.floor(input.peopleCount ?? 1));

  const serviceFee =
    input.includeServiceFee === false ? 0 : Math.round(subtotal * (pct / 100) * 100) / 100;
  const couvert = input.includeCouvert === false ? 0 : Math.round(couvertUnit * people * 100) / 100;
  const total = Math.round((subtotal + serviceFee + couvert) * 100) / 100;
  return { serviceFee, couvert, total };
}

/** Soma o custo teórico (CMV unitário) da ficha técnica de um produto. */
export function computeRecipeCost(
  recipes: RecipeItem[],
  ingredients: Ingredient[],
  productId: string,
): number {
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  const total = recipes
    .filter((r) => r.productId === productId)
    .reduce((sum, r) => {
      const ing = byId.get(r.ingredientId);
      return sum + (ing ? ing.costPerUnit * r.qtyPerUnit : 0);
    }, 0);
  return Math.round(total * 100) / 100;
}

// ------------------------------------------------------------------ Salão
export async function fetchSalonFees(restaurantId: string): Promise<SalonFees> {
  if (!supabase || !restaurantId) return { serviceFeePct: 0, couvertAmount: 0 };
  try {
    const { data, error } = await supabase
      .from("restaurants")
      .select("service_fee_pct, couvert_amount")
      .eq("id", restaurantId)
      .maybeSingle();
    if (error || !data) return { serviceFeePct: 0, couvertAmount: 0 };
    return {
      serviceFeePct: Number((data as { service_fee_pct?: number }).service_fee_pct ?? 0),
      couvertAmount: Number((data as { couvert_amount?: number }).couvert_amount ?? 0),
    };
  } catch {
    return { serviceFeePct: 0, couvertAmount: 0 };
  }
}

export async function saveSalonFees(restaurantId: string, fees: SalonFees): Promise<string | null> {
  if (!supabase) return "Serviço não configurado.";
  const serviceFeePct = Math.max(0, Math.min(30, Number(fees.serviceFeePct) || 0));
  const couvertAmount = Math.max(0, Number(fees.couvertAmount) || 0);
  const { error } = await supabase
    .from("restaurants")
    .update({ service_fee_pct: serviceFeePct, couvert_amount: couvertAmount })
    .eq("id", restaurantId);
  return error ? error.message : null;
}

export async function transferTableOrders(input: {
  sourceTableId: string;
  targetTableId: string;
  merge: boolean;
}): Promise<{ ok: boolean; movedOrders?: number; merged?: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: "Serviço não configurado." };
  const { data, error } = await supabase.rpc("transfer_table_orders", {
    p_source_table_id: input.sourceTableId,
    p_target_table_id: input.targetTableId,
    p_merge: input.merge,
  });
  if (error) return { ok: false, error: error.message };
  if (!data || data.ok !== true) {
    const code = String(data?.error ?? "unknown");
    const map: Record<string, string> = {
      invalid_tables: "Selecione mesas diferentes.",
      source_not_found: "Mesa de origem não encontrada.",
      target_unavailable: "Mesa de destino inativa ou inexistente.",
      forbidden: "Você não tem permissão para transferir mesas.",
    };
    return { ok: false, error: map[code] ?? "Não foi possível transferir a mesa." };
  }
  return {
    ok: true,
    movedOrders: Number(data.moved_orders ?? 0),
    merged: Boolean(data.merged),
  };
}

// ----------------------------------------------------------- Entregadores
export async function fetchDeliveryDrivers(restaurantId: string): Promise<DeliveryDriver[]> {
  if (!supabase || !restaurantId) return [];
  const { data, error } = await supabase
    .from("delivery_drivers")
    .select("id, restaurant_id, name, phone, vehicle, fee_per_delivery_cents, active")
    .eq("restaurant_id", restaurantId)
    .order("name");
  if (error || !data) return [];
  return (data as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name ?? ""),
    phone: String(row.phone ?? ""),
    vehicle: String(row.vehicle ?? "Moto"),
    feePerDeliveryCents: Number(row.fee_per_delivery_cents ?? 0),
    active: Boolean(row.active),
  }));
}

export async function saveDeliveryDriver(
  driver: Omit<DeliveryDriver, "id"> & { id?: string },
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado.";
  const payload = {
    restaurant_id: driver.restaurantId,
    name: driver.name.trim(),
    phone: driver.phone.trim(),
    vehicle: driver.vehicle.trim() || "Moto",
    fee_per_delivery_cents: Math.max(0, Math.round(driver.feePerDeliveryCents)),
    active: driver.active,
  };
  const { error } = driver.id
    ? await supabase.from("delivery_drivers").update(payload).eq("id", driver.id)
    : await supabase.from("delivery_drivers").insert(payload);
  return error ? error.message : null;
}

export async function deleteDeliveryDriver(driverId: string): Promise<string | null> {
  if (!supabase) return "Serviço não configurado.";
  const { error } = await supabase.from("delivery_drivers").delete().eq("id", driverId);
  return error ? error.message : null;
}

export async function assignDeliveryDriver(
  orderId: string,
  driver: DeliveryDriver | null,
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado.";
  const { error } = await supabase
    .from("delivery_orders")
    .update({
      driver_id: driver?.id ?? null,
      driver_fee_cents: driver?.feePerDeliveryCents ?? 0,
    })
    .eq("id", orderId);
  return error ? error.message : null;
}

// ------------------------------------------------------ Insumos & Receitas
export async function fetchIngredients(restaurantId: string): Promise<Ingredient[]> {
  if (!supabase || !restaurantId) return [];
  const { data, error } = await supabase
    .from("ingredients")
    .select("id, restaurant_id, name, unit, stock_qty, min_stock, cost_per_unit")
    .eq("restaurant_id", restaurantId)
    .order("name");
  if (error || !data) return [];
  return (data as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name ?? ""),
    unit: (["un", "g", "kg", "ml", "l"].includes(String(row.unit))
      ? String(row.unit)
      : "un") as IngredientUnit,
    stockQty: Number(row.stock_qty ?? 0),
    minStock: Number(row.min_stock ?? 0),
    costPerUnit: Number(row.cost_per_unit ?? 0),
  }));
}

export async function saveIngredient(
  ingredient: Omit<Ingredient, "id"> & { id?: string },
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado.";
  const payload = {
    restaurant_id: ingredient.restaurantId,
    name: ingredient.name.trim(),
    unit: ingredient.unit,
    stock_qty: Math.max(0, Number(ingredient.stockQty) || 0),
    min_stock: Math.max(0, Number(ingredient.minStock) || 0),
    cost_per_unit: Math.max(0, Number(ingredient.costPerUnit) || 0),
  };
  const { error } = ingredient.id
    ? await supabase.from("ingredients").update(payload).eq("id", ingredient.id)
    : await supabase.from("ingredients").insert(payload);
  return error ? error.message : null;
}

export async function deleteIngredient(ingredientId: string): Promise<string | null> {
  if (!supabase) return "Serviço não configurado.";
  const { error } = await supabase.from("ingredients").delete().eq("id", ingredientId);
  return error ? error.message : null;
}

export async function fetchRecipes(restaurantId: string): Promise<RecipeItem[]> {
  if (!supabase || !restaurantId) return [];
  const { data, error } = await supabase
    .from("product_recipes")
    .select("product_id, ingredient_id, qty_per_unit")
    .eq("restaurant_id", restaurantId);
  if (error || !data) return [];
  return (data as Record<string, unknown>[]).map((row) => ({
    productId: String(row.product_id),
    ingredientId: String(row.ingredient_id),
    qtyPerUnit: Number(row.qty_per_unit ?? 0),
  }));
}

export async function saveRecipeItem(input: {
  restaurantId: string;
  productId: string;
  ingredientId: string;
  qtyPerUnit: number;
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado.";
  const { error } = await supabase.from("product_recipes").upsert(
    {
      restaurant_id: input.restaurantId,
      product_id: input.productId,
      ingredient_id: input.ingredientId,
      qty_per_unit: Math.max(0.001, Number(input.qtyPerUnit) || 0),
    },
    { onConflict: "product_id,ingredient_id" },
  );
  return error ? error.message : null;
}

export async function deleteRecipeItem(productId: string, ingredientId: string): Promise<string | null> {
  if (!supabase) return "Serviço não configurado.";
  const { error } = await supabase
    .from("product_recipes")
    .delete()
    .eq("product_id", productId)
    .eq("ingredient_id", ingredientId);
  return error ? error.message : null;
}
