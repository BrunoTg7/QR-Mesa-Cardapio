// Validador do return_url do checkout do delivery (edge function
// delivery-checkout). Mesma pegada do backurl.ts do plans-checkout: a regra
// mora em supabase/functions/_shared (a edge function importa de lá) e o
// teste fica em src/ porque só aqui o vitest descobre casos.
import { describe, expect, it } from "vitest";
import { isAllowedDeliveryReturnUrl } from "../../supabase/functions/_shared/deliveryReturn.ts";

const TOKEN = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

describe("isAllowedDeliveryReturnUrl", () => {
  it("aceita a tela de acompanhamento do pedido em produção", () => {
    expect(
      isAllowedDeliveryReturnUrl(`https://app.example.com/delivery/track/${TOKEN}`, TOKEN),
    ).toBe(true);
  });

  it("aceita query de retorno no mesmo caminho", () => {
    expect(
      isAllowedDeliveryReturnUrl(`https://app.example.com/delivery/track/${TOKEN}?pagado=1`, TOKEN),
    ).toBe(true);
  });

  it("aceita localhost com porta (dev server do Vite)", () => {
    expect(isAllowedDeliveryReturnUrl(`http://localhost:8443/delivery/track/${TOKEN}`, TOKEN)).toBe(
      true,
    );
  });

  it("recusa o tracking de OUTRO pedido", () => {
    expect(
      isAllowedDeliveryReturnUrl(
        "https://app.example.com/delivery/track/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        TOKEN,
      ),
    ).toBe(false);
  });

  it("recusa outro caminho", () => {
    expect(isAllowedDeliveryReturnUrl(`https://app.example.com/planos?x=${TOKEN}`, TOKEN)).toBe(
      false,
    );
  });

  it("recusa http fora de localhost", () => {
    expect(
      isAllowedDeliveryReturnUrl(`http://app.example.com/delivery/track/${TOKEN}`, TOKEN),
    ).toBe(false);
  });

  it("recusa scheme fora de http(s)", () => {
    expect(isAllowedDeliveryReturnUrl(`ftp://x/delivery/track/${TOKEN}`, TOKEN)).toBe(false);
  });

  it("recusa URL sem token", () => {
    expect(isAllowedDeliveryReturnUrl("https://app.example.com/delivery/track/", TOKEN)).toBe(
      false,
    );
  });
});
