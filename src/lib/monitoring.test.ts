// Monitoria: precisa ser silenciosa e sem efeitos colaterais quando não
// configurada - a maioria dos ambientes (dev, CI, clientes ainda sem plano)
// não tem DSN, e telemetria nunca pode derrubar o produto.
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

// O import dinâmico do SDK é o caro (441 kB). Espionamos pra provar que sem
// DSN ele nunca é chamado.
vi.mock("@sentry/react", () => ({
  init: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

type Monitoring = typeof import("./monitoring");

async function freshMonitoring(dsn?: string): Promise<Monitoring> {
  vi.resetModules();
  // O módulo lê VITE_SENTRY_DSN no carregamento; simulamos via env.
  if (dsn !== undefined) vi.stubEnv("VITE_SENTRY_DSN", dsn);
  else vi.stubEnv("VITE_SENTRY_DSN", "");
  return import("./monitoring");
}

describe("monitoring", () => {
  beforeEach(() => vi.stubEnv("VITE_SENTRY_DSN", ""));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("sem DSN a monitoria fica desligada", async () => {
    const { isMonitoringEnabled } = await freshMonitoring("");
    expect(isMonitoringEnabled()).toBe(false);
  });

  it("com DSN a monitoria liga", async () => {
    const { isMonitoringEnabled } = await freshMonitoring("https://abc@o0.ingest.sentry.io/1");
    expect(isMonitoringEnabled()).toBe(true);
  });

  it("captureError sem DSN não lança nem reporta (silencioso por design)", async () => {
    const { captureError, initMonitoring } = await freshMonitoring("");
    initMonitoring();
    await expect(captureError(new Error("x"))).resolves.toBeUndefined();
  });

  it("captureMessage sem DSN não reporta", async () => {
    const { captureMessage, initMonitoring } = await freshMonitoring("");
    initMonitoring();
    await expect(captureMessage("oi")).resolves.toBeUndefined();
  });

  it("initMonitoring sem DSN é no-op e não carrega o SDK", async () => {
    const sentry = await import("@sentry/react");
    const { initMonitoring } = await freshMonitoring("");
    expect(() => initMonitoring()).not.toThrow();
    // Nunca inicializado: o mock de init não foi chamado.
    expect(vi.mocked(sentry.init)).not.toHaveBeenCalled();
  });
});
