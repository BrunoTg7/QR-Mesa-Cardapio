import type { CSSProperties } from "react";
import { money } from "./data";

type Props = {
  /** Preço cobrado (sempre este - `compare_at_price` é só exibição, migração 34). */
  price: number;
  /** Preço "de"/original opcional. Quando > `price`, aparece riscado ao lado. */
  compareAtPrice?: number | null;
  /** Classes do preço atual (tamanho/peso/cor). O riscado se adapta (menor + cinza). */
  className?: string;
  /** Style inline do preço atual (ex.: cor via `accent`). */
  style?: CSSProperties;
};

/**
 * Preço com desconto opcional ("desconto no prato").
 *
 * Quando `compareAtPrice > price`, mostra o preço antigo riscado ao lado do
 * atual - "~~R$ 50,00~~ R$ 35,00". O valor COBRADO é sempre `price`: o
 * `compare_at_price` existe só para exibição (o servidor não recalcula nada).
 * Se não há desconto (ou o "de" não é maior), renderiza só o preço atual.
 */
export default function Price({ price, compareAtPrice, className = "", style }: Props) {
  const showDiscount =
    compareAtPrice != null && Number.isFinite(compareAtPrice) && compareAtPrice > price;
  return (
    <span
      className={`inline-flex items-baseline gap-1.5 whitespace-nowrap ${className}`.trim()}
      style={style}
    >
      {showDiscount && (
        <s className="text-[0.8em] font-medium text-[#a7b0a6] line-through">
          {money(compareAtPrice)}
        </s>
      )}
      <span>{money(price)}</span>
    </span>
  );
}
