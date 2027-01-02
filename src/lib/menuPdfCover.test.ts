// renderMenuCover desenha a capa A4 (300 DPI) no canvas com a moldura salva no
// QR. Em jsdom não existe canvas 2D - a guarda devolve null e o PDF segue com
// a capa vetorial de fallback (generateMenuPdf). Estes testes pinam o contrato
// "nunca lança": sem canvas, logo que não carrega e nome gigante.
import { describe, expect, it } from "vitest";
import { defaultQrStyle } from "../data";
import { renderFramePage, renderMenuCover, renderMenuQr } from "./menuPdfCover";

describe("renderMenuCover", () => {
  it("devolve null quando não há canvas 2d (jsdom)", async () => {
    await expect(
      renderMenuCover({ style: defaultQrStyle, restaurantName: "Santa Terezinha" }),
    ).resolves.toBeNull();
  });

  // Em jsdom a guarda do canvas (primeira linha) devolve null antes de
  // loadImage/toDataURL - os caminhos de logo/wrap/tainted só exercitam em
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

// Fundo full-bleed das páginas internas (follow-up 2026-12-24): mesma regra
// da capa - sem canvas 2D em jsdom devolve null e o PDF mantém o desenho
// vetorial; o contrato pinado é "nunca lança".
describe("renderFramePage", () => {
  it("devolve null quando não há canvas 2d (jsdom)", async () => {
    await expect(
      renderFramePage({ style: { ...defaultQrStyle, frame: "dourado", fg: "#123456" } }),
    ).resolves.toBeNull();
  });
});

// QR do cardápio na capa: em jsdom a guarda do canvas sai antes de instanciar
// o QRCodeStyling - nunca rejeita, devolve null.
describe("renderMenuQr", () => {
  it("devolve null quando não há canvas 2d (jsdom)", async () => {
    await expect(renderMenuQr("https://exemplo.invalid/cardapio")).resolves.toBeNull();
  });
});
