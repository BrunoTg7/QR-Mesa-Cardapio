// backUrl do plans-checkout (spec 2026-10-17 §7): o /planos de produção
// continua HTTPS-only; em dev, http://localhost (qualquer porta) também é
// aceito — o MP pode se recusar a redirecionar para http:// fora de
// localhost, então a exceção é mínima e proposital. A função mora em
// supabase/functions/_shared/ porque a edge function importa de lá; o teste
// fica em src/ porque só aqui o vitest descobre casos.
import { describe, expect, it } from "vitest";
import { isAllowedCheckoutBackUrl } from "../../supabase/functions/_shared/backurl.ts";

describe("isAllowedCheckoutBackUrl", () => {
  it("aceita o /planos de produção com query de retorno", () => {
    expect(isAllowedCheckoutBackUrl("https://app.example.com/planos?assinatura=retorno")).toBe(
      true,
    );
  });

  it("aceita o /planos de produção sem query", () => {
    expect(isAllowedCheckoutBackUrl("https://app.example.com/planos")).toBe(true);
  });

  it("aceita localhost com porta (dev server do Vite)", () => {
    expect(isAllowedCheckoutBackUrl("http://localhost:8443/planos?assinatura=retorno")).toBe(true);
  });

  it("aceita localhost sem porta", () => {
    expect(isAllowedCheckoutBackUrl("http://localhost/planos")).toBe(true);
  });

  it("recusa outra rota em localhost", () => {
    expect(isAllowedCheckoutBackUrl("http://localhost:8443/cadastro")).toBe(false);
  });

  it("recusa http arbitrário (host fora de localhost continua bloqueado)", () => {
    expect(isAllowedCheckoutBackUrl("http://example.com/planos")).toBe(false);
  });

  it("recusa scheme fora de http(s)", () => {
    expect(isAllowedCheckoutBackUrl("ftp://x/planos")).toBe(false);
  });
});
