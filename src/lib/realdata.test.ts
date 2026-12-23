// Migração 36: NPS passa pela RPC `private.nps_submit` (com segredo do QR) e
// `invalid_qr_key` ganha tradução amigável na sessão do cliente.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, schema } = vi.hoisted(() => ({
  rpc: vi.fn(),
  schema: vi.fn(() => ({ rpc })),
}));

vi.mock("./backend", () => ({
  supabase: { schema },
}));

import { sessionErrorMessage, submitNpsRating } from "./realdata";

beforeEach(() => {
  rpc.mockReset();
  schema.mockClear();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sessionErrorMessage", () => {
  it("traduz invalid_qr_key sem vazar o código cru", () => {
    expect(sessionErrorMessage("invalid_qr_key")).toBe(
      "QR Code inválido ou desatualizado. Peça ao garçom ou escaneie novamente o código da mesa.",
    );
  });

  it("mantém a mensagem genérica para código desconhecido", () => {
    expect(sessionErrorMessage("qualquer_coisa")).toContain(
      "Não foi possível falar com o servidor",
    );
  });
});

describe("submitNpsRating", () => {
  const input = {
    tableUid: "table-1",
    qrKey: "qr-secret",
    score: 5,
    comment: "Muito bom",
    guestName: "Maria",
  };

  it("chama a RPC nps_submit no schema private com o segredo do QR", async () => {
    rpc.mockResolvedValue({ data: { ok: true, id: "nps-1" }, error: null });

    await expect(submitNpsRating(input)).resolves.toEqual({ ok: true });
    expect(schema).toHaveBeenCalledWith("private");
    expect(rpc).toHaveBeenCalledWith("nps_submit", {
      p_table_id: "table-1",
      p_qr_key: "qr-secret",
      p_score: 5,
      p_comment: "Muito bom",
      p_guest_name: "Maria",
    });
  });

  it("sinaliza unavailable quando o banco ainda não tem a migração", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function private.nps_submit" },
    });

    await expect(submitNpsRating(input)).resolves.toEqual({ ok: false, unavailable: true });
  });

  it("devolve o código de recusa do banco (ex.: invalid_qr_key)", async () => {
    rpc.mockResolvedValue({ data: { ok: false, error: "invalid_qr_key" }, error: null });

    await expect(submitNpsRating(input)).resolves.toEqual({ ok: false, error: "invalid_qr_key" });
  });
});
