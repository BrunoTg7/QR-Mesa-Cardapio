import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Product, ProductMediaItem } from "./data";
import { ProductMediaCarousel, ReelsFeedModal, SocialProductCard } from "./SocialProductCard";

const burger: Product = {
  id: "p1",
  name: "X-Burger",
  description: "Pão brioche, carne 180g e cheddar",
  price: 32,
  category: "Lanches",
  image: "https://cdn.example.com/burger1.jpg",
  available: true,
  stockQty: null,
  windows: [],
  prepTimeMin: 18,
};

const fries: Product = {
  id: "p2",
  name: "Batata Rústica",
  description: "Crocante com alecrim",
  price: 22,
  category: "Porções",
  image: "https://cdn.example.com/fries.jpg",
  available: true,
  stockQty: null,
  windows: [],
};

const extraMedia: ProductMediaItem[] = [
  { id: "m1", productId: "p1", kind: "image", url: "https://cdn.example.com/burger2.jpg", position: 0 },
];

describe("ProductMediaCarousel", () => {
  it("exibe setas e contador e navega entre as fotos ao clicar", async () => {
    render(<ProductMediaCarousel product={burger} extraMedia={extraMedia} />);
    expect(screen.getByText("1/2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Próxima foto" }));
    expect(screen.getByText("2/2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Foto anterior" }));
    expect(screen.getByText("1/2")).toBeInTheDocument();
  });

  it("permite pular diretamente pela bolinha do carrossel", async () => {
    render(<ProductMediaCarousel product={burger} extraMedia={extraMedia} />);
    await userEvent.click(screen.getByRole("button", { name: "Ver mídia 2 de 2" }));
    expect(screen.getByText("2/2")).toBeInTheDocument();
  });
});

describe("SocialProductCard", () => {
  it("não exibe tempo médio de visualização no card público e dispara curtida", async () => {
    const onToggleLike = vi.fn();
    const onOpen = vi.fn();
    render(
      <SocialProductCard
        product={burger}
        metrics={{ productId: "p1", likesCount: 12, viewsCount: 80, avgViewSeconds: 24 }}
        accent="#1e4433"
        onOpen={onOpen}
        onToggleLike={onToggleLike}
      />,
    );
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("80")).toBeInTheDocument();
    // Tempo médio é métrica interna do restaurante, não do card público.
    expect(screen.queryByText("24s")).toBeNull();
    // Tempo estimado de preparo aparece normalmente.
    expect(screen.getByText("~18 min")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Curtir X-Burger" }));
    expect(onToggleLike).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("ReelsFeedModal", () => {
  it("navega entre pratos pelas setas e abre a gaveta de adicionais", async () => {
    render(
      <ReelsFeedModal
        products={[burger, fries]}
        initialProductId="p1"
        restaurantName="Casa Teste"
        mediaMap={{}}
        metricsMap={{}}
        likedIds={new Set()}
        accent="#1e4433"
        onClose={vi.fn()}
        onToggleLike={vi.fn()}
        renderSheet={(product) => <div>Opções de {product.name}</div>}
      />,
    );
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Próximo prato" }));
    expect(screen.getByText("2 / 2")).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Abrir adicionais e observações de Batata Rústica" }),
    );
    expect(screen.getByText("Opções de Batata Rústica")).toBeInTheDocument();
  });
});
