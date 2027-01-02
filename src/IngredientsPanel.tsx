// Painel de estoque por ficha técnica / insumos (migração 45).
import { useEffect, useState } from "react";
import { AlertTriangle, FlaskConical, Plus, Trash2 } from "lucide-react";
import { money, type Product } from "./data";
import {
  computeRecipeCost,
  deleteIngredient,
  deleteRecipeItem,
  fetchIngredients,
  fetchRecipes,
  saveIngredient,
  saveRecipeItem,
  type Ingredient,
  type IngredientUnit,
  type RecipeItem,
} from "./lib/restaurantOps";

export default function IngredientsPanel({
  restaurantId,
  products,
  disabled = false,
}: {
  restaurantId: string;
  products: Product[];
  disabled?: boolean;
}) {
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [recipes, setRecipes] = useState<RecipeItem[]>([]);
  const [name, setName] = useState("");
  const [unit, setUnit] = useState<IngredientUnit>("g");
  const [stockQty, setStockQty] = useState("");
  const [minStock, setMinStock] = useState("");
  const [costPerUnit, setCostPerUnit] = useState("");
  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id ?? "");
  const [recipeIngId, setRecipeIngId] = useState("");
  const [recipeQty, setRecipeQty] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    const [ings, recs] = await Promise.all([
      fetchIngredients(restaurantId),
      fetchRecipes(restaurantId),
    ]);
    setIngredients(ings);
    setRecipes(recs);
    if (!recipeIngId && ings[0]) setRecipeIngId(ings[0].id);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);

  const handleAddIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || disabled) return;
    setNotice(null);
    const err = await saveIngredient({
      restaurantId,
      name,
      unit,
      stockQty: Number(stockQty) || 0,
      minStock: Number(minStock) || 0,
      costPerUnit: Number(costPerUnit) || 0,
    });
    if (err) {
      setNotice(`${err} (confira se a migração 45 foi aplicada no Supabase).`);
      return;
    }
    setName("");
    setStockQty("");
    setMinStock("");
    setCostPerUnit("");
    setNotice("Insumo cadastrado!");
    void load();
  };

  const handleAddRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductId || !recipeIngId || !(Number(recipeQty) > 0) || disabled) return;
    const err = await saveRecipeItem({
      restaurantId,
      productId: selectedProductId,
      ingredientId: recipeIngId,
      qtyPerUnit: Number(recipeQty),
    });
    if (err) {
      setNotice(err);
      return;
    }
    setRecipeQty("");
    setNotice("Insumo vinculado à ficha técnica!");
    void load();
  };

  const productRecipes = recipes.filter((r) => r.productId === selectedProductId);
  const selectedCost = computeRecipeCost(recipes, ingredients, selectedProductId);
  const ingById = new Map(ingredients.map((i) => [i.id, i]));

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[#e6ebe4] bg-white p-5 sm:p-6">
        <div className="mb-5">
          <span className="eyebrow">ESTOQUE AVANÇADO</span>
          <h3 className="mt-1 font-['Manrope'] text-[20px] font-extrabold tracking-[-0.03em] text-[#1f3b2a]">
            Insumos & Matéria-prima
          </h3>
          <p className="mt-1 text-[12px] text-[#55715a]">
            Cada pedido vendido dá baixa automática nos insumos vinculados à ficha técnica do prato
            (e estorna automaticamente se o pedido for cancelado).
          </p>
        </div>

        <form onSubmit={handleAddIngredient} className="mb-5 grid gap-2.5 sm:grid-cols-6">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex.: Blend bovino"
            disabled={disabled}
            className="input-field sm:col-span-2"
          />
          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value as IngredientUnit)}
            disabled={disabled}
            className="input-field"
          >
            <option value="g">g</option>
            <option value="kg">kg</option>
            <option value="ml">ml</option>
            <option value="l">l</option>
            <option value="un">un</option>
          </select>
          <input
            type="number"
            min={0}
            step="any"
            value={stockQty}
            onChange={(e) => setStockQty(e.target.value)}
            placeholder="Estoque"
            disabled={disabled}
            className="input-field"
          />
          <input
            type="number"
            min={0}
            step="any"
            value={minStock}
            onChange={(e) => setMinStock(e.target.value)}
            placeholder="Mínimo"
            disabled={disabled}
            className="input-field"
          />
          <button type="submit" disabled={disabled} className="btn-primary justify-center">
            <Plus size={15} /> Add
          </button>
        </form>

        {notice && (
          <p role="status" className="mb-4 rounded-xl bg-[#edf7e9] px-4 py-2.5 text-[12px] font-semibold text-[#2d5e35]">
            {notice}
          </p>
        )}

        {ingredients.length === 0 ? (
          <p className="empty-state">Nenhum insumo cadastrado ainda.</p>
        ) : (
          <div className="divide-y divide-[#edf0ea] overflow-hidden rounded-2xl border border-[#e6ebe4]">
            {ingredients.map((ing) => {
              const low = ing.minStock > 0 && ing.stockQty <= ing.minStock;
              return (
                <div key={ing.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="flex items-center gap-2 text-[13px] font-extrabold text-[#1c2820]">
                      {ing.name}
                      {low && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          <AlertTriangle size={10} /> Baixo
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-[#55715a]">
                      Estoque: <strong>{ing.stockQty}</strong> {ing.unit} · Mín: {ing.minStock}{" "}
                      {ing.unit}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remover ${ing.name}`}
                    disabled={disabled}
                    onClick={() => void deleteIngredient(ing.id).then(load)}
                    className="rounded-lg p-2 text-[#8a4a3a] hover:bg-red-50"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[#e6ebe4] bg-white p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="flex items-center gap-2 font-['Manrope'] text-[17px] font-extrabold text-[#1f3b2a]">
              <FlaskConical size={18} /> Ficha técnica por produto
            </h4>
            <p className="mt-1 text-[12px] text-[#55715a]">
              Vincule os insumos usados em 1 unidade do prato.
            </p>
          </div>
          {selectedCost > 0 && (
            <span className="rounded-full bg-[#eef4ea] px-3 py-1.5 text-[12px] font-bold text-[#1e4433]">
              CMV estimado: {money(selectedCost)}
            </span>
          )}
        </div>

        <select
          value={selectedProductId}
          onChange={(e) => setSelectedProductId(e.target.value)}
          className="input-field mb-4 w-full sm:max-w-sm"
        >
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <form onSubmit={handleAddRecipe} className="mb-4 flex flex-wrap gap-2.5">
          <select
            value={recipeIngId}
            onChange={(e) => setRecipeIngId(e.target.value)}
            disabled={disabled || ingredients.length === 0}
            className="input-field flex-1 min-w-[180px]"
          >
            <option value="">Escolha o insumo</option>
            {ingredients.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.unit})
              </option>
            ))}
          </select>
          <input
            type="number"
            min={0.001}
            step="any"
            value={recipeQty}
            onChange={(e) => setRecipeQty(e.target.value)}
            placeholder="Qtd por prato"
            disabled={disabled}
            className="input-field w-36"
          />
          <button
            type="submit"
            disabled={disabled || !recipeIngId || !selectedProductId}
            className="btn-primary"
          >
            Vincular
          </button>
        </form>

        {productRecipes.length === 0 ? (
          <p className="text-[12px] text-[#55715a]">
            Nenhum insumo vinculado a este produto ainda.
          </p>
        ) : (
          <ul className="space-y-2">
            {productRecipes.map((r) => {
              const ing = ingById.get(r.ingredientId);
              return (
                <li
                  key={r.ingredientId}
                  className="flex items-center justify-between rounded-xl border border-[#edf0ea] bg-[#fafbf9] px-4 py-2.5 text-[12px]"
                >
                  <span className="font-semibold text-[#1c2820]">
                    {ing?.name ?? "Insumo"} - <strong>{r.qtyPerUnit}</strong> {ing?.unit ?? ""}
                  </span>
                  <button
                    type="button"
                    aria-label="Desvincular insumo"
                    disabled={disabled}
                    onClick={() => void deleteRecipeItem(r.productId, r.ingredientId).then(load)}
                    className="rounded p-1 text-[#8a4a3a] hover:bg-red-50"
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
