import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { normalizeRestaurant } from "./lib/auth";
import MenuStudio from "./MenuStudio";

const { updateRestaurantBrand } = vi.hoisted(() => ({
  updateRestaurantBrand: vi.fn(async (): Promise<string | null> => null),
}));

vi.mock("./lib/realdata", () => ({
  setMenuPublished: vi.fn(async () => null),
  updateRestaurantBrand,
  uploadRestaurantAsset: vi.fn(),
}));

const restaurant = normalizeRestaurant({
  id: "restaurante-1",
  name: "Casa da Praça",
  slug: "casa-da-praca",
  plan: "basico",
  status: "ativo",
  city: "São Paulo",
  monthly_price: 49.9,
  logo_url: "",
  banner_url: "",
  theme_color: "#1e4433",
  published: true,
  description: "Comida de verdade.",
  hours: "Seg a Sex, 18h às 23h · Sáb e Dom, 12h às 23h",
  address: "Rua das Flores, 120 - Centro",
  phone: "(11) 99999-0000",
  cep: "01310-100",
  social_links: { instagram: "https://instagram.com/loja" },
});

const renderStudio = () =>
  render(
    <MenuStudio
      restaurant={restaurant}
      products={[]}
      categories={[]}
      tables={[]}
      canEdit
      go={vi.fn()}
      onSaved={vi.fn()}
    />,
  );

afterEach(() => {
  vi.unstubAllGlobals();
  updateRestaurantBrand.mockClear();
});

describe("MenuStudio - perfil público", () => {
  it("mostra editor de horário por dia, endereço com CEP e redes sociais", () => {
    renderStudio();
    expect(screen.getByRole("button", { name: "Por dia" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Texto livre" })).toBeTruthy();
    expect(screen.getByLabelText("CEP")).toHaveValue("01310-100");
    expect(screen.getByLabelText(/Rua \/ avenida/i)).toHaveValue("Rua das Flores");
    expect(screen.getByLabelText(/Instagram/i)).toHaveValue("https://instagram.com/loja");
    expect(screen.getByText(/Prévia na página pública/i)).toBeTruthy();
  });

  it("busca o CEP na mesma página e salva os campos novos", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          logradouro: "Avenida Paulista",
          bairro: "Bela Vista",
          localidade: "São Paulo",
          uf: "SP",
        }),
      })),
    );
    const user = userEvent.setup();
    renderStudio();

    await user.clear(screen.getByLabelText("CEP"));
    await user.type(screen.getByLabelText("CEP"), "01310100");
    await user.click(screen.getByRole("button", { name: /buscar/i }));

    await waitFor(
      () => expect(screen.getByLabelText(/Rua \/ avenida/i)).toHaveValue("Avenida Paulista"),
      { timeout: 10000 },
    );
    expect(screen.getByLabelText(/Bairro/i)).toHaveValue("Bela Vista");
    expect(screen.getByLabelText(/Cidade/i)).toHaveValue("São Paulo");
    expect(screen.getByLabelText(/UF/i)).toHaveValue("SP");

    const instagram = screen.getByLabelText(/Instagram/i);
    await user.clear(instagram);
    await user.type(instagram, "@lojanova");
    await user.click(screen.getByRole("button", { name: /salvar sobre o restaurante/i }));

    await waitFor(() => expect(updateRestaurantBrand).toHaveBeenCalled(), { timeout: 10000 });
    expect(updateRestaurantBrand).toHaveBeenCalledWith({
      restaurantId: "restaurante-1",
      address: "Avenida Paulista, 120 - Bela Vista",
      city: "São Paulo/SP",
      socialLinks: {
        instagram: "https://instagram.com/lojanova",
        facebook: "",
        tiktok: "",
        youtube: "",
      },
    });
  }, 15000);

  it("estampa, formato de botão e cor de texto entram no tema salvo", async () => {
    const user = userEvent.setup();
    renderStudio();

    // Seções fechadas (<details>): abre clicando no título.
    await user.click(screen.getByText("Fundo"));
    await user.click(screen.getByRole("button", { name: "Xadrez" }));

    await user.click(screen.getByText("Botões"));
    await user.click(screen.getByRole("button", { name: "Pílula" }));

    await user.click(screen.getByText("Cor do texto"));
    await user.click(screen.getByRole("button", { name: "Texto Preto" }));

    expect(screen.getByText("Alterações não salvas")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Salvar aparência" }));

    await waitFor(() => expect(updateRestaurantBrand).toHaveBeenCalled(), { timeout: 10000 });
    const payload = (updateRestaurantBrand.mock.calls as unknown[][]).at(-1)?.[0] as
      | {
          restaurantId: string;
          theme: {
            bg: { pattern: string | null };
            buttonStyle: string;
            text: { auto: boolean; color: string };
          };
        }
      | undefined;
    expect(payload?.restaurantId).toBe("restaurante-1");
    expect(payload?.theme.bg.pattern).toBe("xadrez");
    expect(payload?.theme.buttonStyle).toBe("pill");
    expect(payload?.theme.text).toEqual({ auto: false, color: "#000000" });
  }, 15000);

  it("mostra as seções de cabeçalho e imagem de entrada", () => {
    renderStudio();
    expect(screen.getByText("Cabeçalho")).toBeTruthy();
    expect(screen.getByText("Imagem de entrada (mesa)")).toBeTruthy();
    expect(screen.getByText("Colunas do cardápio")).toBeTruthy();
  });

  it("cor do botão e colunas da grade entram no tema salvo", async () => {
    const user = userEvent.setup();
    renderStudio();

    // Botões → cor fixa vinho (swatch da paleta).
    await user.click(screen.getByText("Botões"));
    await user.click(screen.getByRole("button", { name: "Cor do botão #7a1f2b" }));

    // Colunas do cardápio → 4 no computador (celular continua no padrão 2).
    await user.click(screen.getByText("Colunas do cardápio"));
    await user.click(screen.getByRole("button", { name: "No computador: 4 colunas" }));

    await user.click(screen.getByRole("button", { name: "Salvar aparência" }));

    await waitFor(() => expect(updateRestaurantBrand).toHaveBeenCalled(), { timeout: 10000 });
    const payload = (updateRestaurantBrand.mock.calls as unknown[][]).at(-1)?.[0] as
      | {
          theme: {
            button: { auto: boolean; color: string };
            grid: { mobile: number; desktop: number };
          };
        }
      | undefined;
    expect(payload?.theme.button).toEqual({ auto: false, color: "#7a1f2b" });
    expect(payload?.theme.grid).toEqual({ mobile: 2, desktop: 4 });
  });

  it("a imagem de entrada sobe para a pasta do restaurante (não 'preview')", async () => {
    const { uploadRestaurantAsset } = await import("./lib/realdata");
    vi.mocked(uploadRestaurantAsset).mockResolvedValue({
      url: "https://cdn.example/entrada.png",
    });
    const user = userEvent.setup();
    renderStudio();

    await user.click(screen.getByText("Imagem de entrada (mesa)"));
    // Campos de imagem da tela: logo, banner e - por último - a entrada.
    const inputs = document.querySelectorAll('input[type="file"]');
    const entranceInput = inputs[inputs.length - 1];
    expect(entranceInput).toBeTruthy();

    const file = new File(["fake"], "entrada.png", { type: "image/png" });
    fireEvent.change(entranceInput, { target: { files: [file] } });

    await waitFor(() => expect(uploadRestaurantAsset).toHaveBeenCalled(), { timeout: 10000 });
    expect(uploadRestaurantAsset).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: "restaurante-1", kind: "product" }),
    );
  });

  it("avisa para aplicar a migração 37 quando o banco ainda não tem as colunas", async () => {
    updateRestaurantBrand.mockResolvedValueOnce(
      "Could not find the 'cep' column of 'restaurants' in the schema cache",
    );
    const user = userEvent.setup();
    renderStudio();

    await user.clear(screen.getByLabelText("CEP"));
    await user.type(screen.getByLabelText("CEP"), "01001000");
    await user.click(screen.getByRole("button", { name: /salvar sobre o restaurante/i }));

    expect(await screen.findByRole("status")).toHaveTextContent(/migração 37/i);
  });
});
