// renderMenuCover desenha a capa A4 (300 DPI) no canvas com a moldura salva no
// QR. Em jsdom não existe canvas 2D — a guarda devolve null e o PDF segue com
// a capa vetorial de fallback (generateMenuPdf). Estes testes pinam o contrato
// "nunca lança": sem canvas, logo que não carrega e nome gigante.
import { describe, expect, it } from "vitest";
import { defaultQrStyle } from "../data";
import { renderMenuCover } from "./menuPdfCover";

describe("renderMenuCover", () => {
  it("devolve null quando não há canvas 2d (jsdom)", async () => {
    await expect(
      renderMenuCover({ style: defaultQrStyle, restaurantName: "Santa Terezinha" }),
    ).resolves.toBeNull();
  });

  // Em jsdom a guarda do canvas (primeira linha) devolve null antes de
  // loadImage/toDataURL — os caminhos de logo/wrap/tainted só exercitam em
  // navegador (checagem manual do plano). O contrato pinado aqui é: nunca
  // rejeita, mesmo com logoUrl inválido e nome gigante.
  it("não rejeita sem canvas mesmo com logoUrl e nome gigante", async () => {
    await expect(
      renderMenuCover({
        style: { ...defaultQrStyle, frame: "dourado", fg: "#123456" },
        restaurantName: "X".repeat(120),
        logoUrl: "https://exemplo.invalid/logo.png",
      }),
    ).resolves.toBeNull();
  });
});
