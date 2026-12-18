// "Desconto no prato" — exibição do preço riscado.
//
// Regra: o riscado (`<s>`) só aparece quando `compareAtPrice > price`. O
// preço cobrado é sempre `price`. Usa `money()` + `textContent` porque o
// formato tem NBSP (getByText com espaço normal não casa).
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import Price from "./Price";
import { money } from "./data";

describe("Price", () => {
  it("renderiza só o preço quando não há compareAtPrice", () => {
    const { container } = render(<Price price={35} />);
    expect(container.querySelector("s")).toBeNull();
    expect(container.textContent).toContain(money(35));
  });

  it("mostra o preço antigo riscado quando compareAtPrice > price", () => {
    const { container } = render(<Price price={35} compareAtPrice={50} />);
    const s = container.querySelector("s");
    expect(s).not.toBeNull();
    expect(s?.textContent).toContain(money(50));
    // o preço cobrado continua visível
    expect(container.textContent).toContain(money(35));
  });

  it("não risca quando compareAtPrice <= price (sem desconto real)", () => {
    const { container } = render(<Price price={35} compareAtPrice={30} />);
    expect(container.querySelector("s")).toBeNull();
    expect(container.textContent).toContain(money(35));
  });

  it("ignora compareAtPrice inválido (null/NaN/0)", () => {
    const { container, rerender } = render(<Price price={35} compareAtPrice={null} />);
    expect(container.querySelector("s")).toBeNull();
    rerender(<Price price={35} compareAtPrice={NaN} />);
    expect(container.querySelector("s")).toBeNull();
    rerender(<Price price={35} compareAtPrice={0} />);
    expect(container.querySelector("s")).toBeNull();
  });

  it("aplica className e style no preço atual", () => {
    const { container } = render(
      <Price price={35} className="texto-custom" style={{ color: "red" }} />,
    );
    const outer = container.querySelector("span");
    expect(outer?.className).toContain("texto-custom");
    expect(outer?.getAttribute("style")).toContain("red");
  });
});
