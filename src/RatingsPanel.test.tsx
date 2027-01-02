// Painel "Avaliações" do Manager - fecha o ciclo do NPS (S6).
//
// O cliente já grava a nota (1-5) + comentário em `nps_ratings` na tela
// "thanks". Este painel é a leitura que faltava: média, distribuição e
// comentários. Regressões cobertas: estado vazio, média/distribuição,
// comentário listado e mesa mapeada pelo `uid` (não pelo número).
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("./lib/realdata", () => ({
  fetchNpsRatings: vi.fn(),
}));

import RatingsPanel from "./RatingsPanel";
import { fetchNpsRatings } from "./lib/realdata";

const mockFetch = vi.mocked(fetchNpsRatings);
const now = new Date().toISOString();

describe("RatingsPanel", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("mostra o estado vazio quando não há avaliações", async () => {
    mockFetch.mockResolvedValue([]);
    render(<RatingsPanel restaurantId="r1" />);
    expect(await screen.findByText(/Nenhuma avaliação ainda/i)).toBeInTheDocument();
  });

  it("busca as avaliações do restaurante informado", async () => {
    mockFetch.mockResolvedValue([]);
    render(<RatingsPanel restaurantId="r-teste" />);
    await screen.findByText(/Nenhuma avaliação ainda/i);
    expect(mockFetch).toHaveBeenCalledWith("r-teste");
  });

  it("calcula a média e lista os comentários com a mesa certa", async () => {
    mockFetch.mockResolvedValue([
      {
        id: "1",
        table_id: "uid-1",
        score: 5,
        comment: "Comida ótima",
        guest_name: "Ana",
        created_at: now,
      },
      { id: "2", table_id: "uid-1", score: 4, comment: "", guest_name: "", created_at: now },
      {
        id: "3",
        table_id: "uid-2",
        score: 3,
        comment: "Demorou um pouco",
        guest_name: "Beto",
        created_at: now,
      },
    ]);
    render(
      <RatingsPanel
        restaurantId="r1"
        tables={[
          { id: 1, uid: "uid-1" },
          { id: 2, uid: "uid-2" },
        ]}
      />,
    );
    // média (5+4+3)/3 = 4.0
    expect(await screen.findByText("4.0")).toBeInTheDocument();
    expect(screen.getByText(/Comida ótima/i)).toBeInTheDocument();
    expect(screen.getByText(/Demorou um pouco/i)).toBeInTheDocument();
    // comentário vazio não vira card
    expect(screen.queryByText('""')).not.toBeInTheDocument();
    // mesa mapeada pelo uid → número de exibição
    expect(screen.getByText(/Mesa 01/)).toBeInTheDocument();
    expect(screen.getByText(/Mesa 02/)).toBeInTheDocument();
  });

  it("mostra a contagem de satisfeitos (4 ou 5 estrelas)", async () => {
    mockFetch.mockResolvedValue([
      { id: "1", table_id: "uid-1", score: 5, comment: "", guest_name: "", created_at: now },
      { id: "2", table_id: "uid-1", score: 5, comment: "", guest_name: "", created_at: now },
      { id: "3", table_id: "uid-2", score: 2, comment: "", guest_name: "", created_at: now },
    ]);
    render(<RatingsPanel restaurantId="r1" />);
    // 2 de 3 = 67% satisfeitos
    expect(await screen.findByText("67%")).toBeInTheDocument();
  });
});
