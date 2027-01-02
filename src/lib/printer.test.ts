// printer.ts - ponte HTTP→TCP 9100 (impressora de rede): normalização da URL,
// teste de /health e envio dos bytes ESC/POS em base64.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PRINT_SETTINGS,
  normalizePrintSettings,
  type PrintSettings,
} from "../data";
import {
  isBridgeConfigured,
  normalizeBridgeUrl,
  printViaBridge,
  testBridge,
} from "./printer";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("normalizeBridgeUrl / isBridgeConfigured", () => {
  it("completa protocolo e rota /print quando faltam", () => {
    expect(normalizeBridgeUrl("127.0.0.1:9123")).toBe("http://127.0.0.1:9123/print");
    expect(normalizeBridgeUrl("http://127.0.0.1:9123")).toBe("http://127.0.0.1:9123/print");
    expect(normalizeBridgeUrl(" http://127.0.0.1:9123/print ")).toBe(
      "http://127.0.0.1:9123/print",
    );
    expect(normalizeBridgeUrl("")).toBe("");
  });

  it("considera a ponte configurada só quando há URL", () => {
    expect(isBridgeConfigured({ bridgeUrl: "  " })).toBe(false);
    expect(isBridgeConfigured({ bridgeUrl: "http://127.0.0.1:9123/print" })).toBe(true);
    expect(isBridgeConfigured(null)).toBe(false);
  });
});

describe("normalizePrintSettings", () => {
  it("preenche os defaults da ponte em jsonb antigo", () => {
    expect(normalizePrintSettings({ paperWidth: 58, autoPrint: true })).toEqual({
      ...DEFAULT_PRINT_SETTINGS,
      paperWidth: 58,
      autoPrint: true,
    });
  });

  it("mantém a configuração da impressora de rede e valida a porta", () => {
    expect(
      normalizePrintSettings({
        paperWidth: 80,
        autoPrint: false,
        bridgeUrl: " http://127.0.0.1:9123/print ",
        printerHost: " 192.168.0.50 ",
        printerPort: 9101,
        bridgeToken: " segredo ",
      }),
    ).toEqual<PrintSettings>({
      paperWidth: 80,
      autoPrint: false,
      bridgeUrl: "http://127.0.0.1:9123/print",
      printerHost: "192.168.0.50",
      printerPort: 9101,
      bridgeToken: "segredo",
    });
    expect(normalizePrintSettings({ printerPort: 99999 })?.printerPort).toBe(9100);
    expect(normalizePrintSettings({ printerPort: "abc" })?.printerPort).toBe(9100);
  });
});

describe("testBridge", () => {
  it("consulta /health no mesmo host/porta da URL da ponte", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, printerHost: "192.168.0.50", printerPort: 9100 }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await testBridge({ bridgeUrl: "http://127.0.0.1:9123/print" });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:9123/health",
      expect.objectContaining({ method: "GET" }),
    );
    expect(result.ok).toBe(true);
    expect(result.message).toMatch(/Ponte online/);
    expect(result.message).toMatch(/192\.168\.0\.50:9100/);
  });

  it("devolve erro amigável quando a ponte não responde", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connection refused");
      }),
    );
    const result = await testBridge({ bridgeUrl: "http://127.0.0.1:9123/print" });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/print-bridge\.mjs/);
  });
});

describe("printViaBridge", () => {
  it("envia host, porta, token e bytes em base64", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, bytes: 3 }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const error = await printViaBridge({
      bridgeUrl: "http://127.0.0.1:9123",
      host: " 192.168.0.50 ",
      port: 9100,
      token: "segredo",
      bytes: new Uint8Array([65, 66, 67]),
    });
    expect(error).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:9123/print",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          Authorization: "Bearer segredo",
        }),
        body: JSON.stringify({ host: "192.168.0.50", port: 9100, base64: "QUJD" }),
      }),
    );
  });

  it("repassa a mensagem de erro da ponte", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 502,
        json: async () => ({ ok: false, error: "Timeout ao conectar em 192.168.0.50:9100" }),
      })),
    );
    const error = await printViaBridge({
      bridgeUrl: "http://127.0.0.1:9123/print",
      bytes: new Uint8Array([1]),
    });
    expect(error).toBe("Timeout ao conectar em 192.168.0.50:9100");
  });

  it("avisa quando a URL da ponte não foi configurada", async () => {
    expect(await printViaBridge({ bridgeUrl: "", bytes: new Uint8Array() })).toMatch(
      /Configure a URL da ponte/,
    );
  });
});
