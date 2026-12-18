// Predicado único de ativação (D16) + helpers de plano (Fase 4).
// É a função mais perigosa do front: errar aqui é deixar cliente bloqueado
// sem motivo ou dar painel de graça — por isso a matriz inteira de estados.
import { describe, expect, it } from "vitest";
import {
  BASIC_TABLE_LIMIT,
  canVerify,
  planLabel,
  planPrice,
  planPriceLabel,
  planStatusLabel,
  subscriptionState,
  tableLimit,
  tableLimitMessage,
  trialDaysLeft,
  trialEndsIn,
  verifyMessage,
  verifyResultOutcome,
  verifyTone,
} from "./subscription";

const DAY_MS = 86_400_000;
const isoIn = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();

describe("subscriptionState", () => {
  it("status ativo é ativo, sem olhar a data", () => {
    expect(subscriptionState({ status: "ativo" })).toBe("ativo");
    expect(subscriptionState({ status: "ativo", trial_ends_at: isoIn(-30) })).toBe("ativo");
  });

  it("teste com validade futura é trial", () => {
    expect(subscriptionState({ status: "teste", trial_ends_at: isoIn(3) })).toBe("trial");
  });

  it("teste com validade passada é vencido", () => {
    expect(subscriptionState({ status: "teste", trial_ends_at: isoIn(-1) })).toBe("vencido");
  });

  it("coluna trial_ends_at que NÃO CHEGOU (undefined) = desconhecido (fail-open)", () => {
    // Enquanto a migração 04 não rodar, PostgREST não emite a chave e o painel
    // precisa continuar abrindo — este é o contrato do fail-open.
    expect(subscriptionState({ status: "teste" })).toBe("desconhecido");
  });

  it("trial nulo com status de teste é vencido (legado sem backfill, D14)", () => {
    expect(subscriptionState({ status: "teste", trial_ends_at: null })).toBe("vencido");
  });

  it("data impossível é vencido, nunca estoura", () => {
    expect(subscriptionState({ status: "teste", trial_ends_at: "nao-e-data" })).toBe("vencido");
  });

  it("inadimplente é suspenso (assinatura cancelada/renegada)", () => {
    expect(subscriptionState({ status: "inadimplente" })).toBe("suspenso");
  });

  it("status vazio ou desconhecido é desconhecido", () => {
    expect(subscriptionState({ status: "" })).toBe("desconhecido");
    expect(subscriptionState({ status: "qualquer-coisa" })).toBe("desconhecido");
  });

  it("não é sensível a maiúsculas (o banco guarda minúsculo, mas ninguém garante)", () => {
    expect(subscriptionState({ status: "Ativo" })).toBe("ativo");
    expect(subscriptionState({ status: "TESTE", trial_ends_at: isoIn(1) })).toBe("trial");
  });
});

describe("trialDaysLeft", () => {
  it("sem data confiável não mostra número", () => {
    expect(trialDaysLeft(undefined)).toBeNull();
    expect(trialDaysLeft(null)).toBeNull();
    expect(trialDaysLeft("quebrada")).toBeNull();
  });

  it("arredonda para cima (banner de 1 dia e meio mostra 2)", () => {
    expect(trialDaysLeft(new Date(Date.now() + 1.5 * DAY_MS).toISOString())).toBe(2);
  });

  it("trial já vencido fica em zero ou negativo", () => {
    expect(trialDaysLeft(isoIn(-2))).toBeLessThanOrEqual(0);
  });
});

describe("trialEndsIn", () => {
  it("concede 7 dias por padrão", () => {
    const end = Date.parse(trialEndsIn());
    expect(end).toBeGreaterThan(Date.now());
    expect(end).toBeLessThanOrEqual(Date.now() + 7 * DAY_MS + 1000);
  });
});

describe("helpers de plano", () => {
  it("planLabel/planPrice caem no Básico para lixo e para caixa alta", () => {
    expect(planLabel("profissional")).toBe("Plano Profissional");
    expect(planLabel("  Basico ")).toBe("Plano Básico");
    expect(planLabel("")).toBe("Plano Básico");
    expect(planPrice("nada-a-ver")).toBe(49.9);
  });

  it("planStatusLabel só mostra plano quando existe; sem plano ativo fala 'Sem plano'", () => {
    expect(planStatusLabel("ativo", "basico")).toBe("Plano Básico");
    expect(planStatusLabel("ativo", "profissional")).toBe("Plano Profissional");
    expect(planStatusLabel("trial", "basico")).toBe("Teste grátis");
    expect(planStatusLabel("vencido", "basico")).toBe("Sem plano");
    expect(planStatusLabel("suspenso", "profissional")).toBe("Sem plano");
    expect(planStatusLabel("desconhecido", "basico")).toBe("Sem plano");
    expect(planStatusLabel(null, "basico")).toBe("");
  });

  it("planPriceLabel formata em pt-BR (o preço do Settings bate com o da landing)", () => {
    expect(planPriceLabel("basico")).toBe("49,90");
    expect(planPriceLabel("profissional")).toBe("89,90");
  });

  it("tableLimit: 15 no Básico, ilimitado no Profissional", () => {
    expect(tableLimit("basico")).toBe(BASIC_TABLE_LIMIT);
    expect(tableLimit("profissional")).toBeNull();
    expect(tableLimit("qualquer")).toBe(BASIC_TABLE_LIMIT);
  });

  it("tableLimitMessage lembra o número do limite (texto único D8)", () => {
    expect(tableLimitMessage(15)).toContain("15");
  });
});

// Reconciliação do Mercado Pago (spec 2026-10-17): throttle sob demanda e
// contrato de mensagens da §4. Tudo puro — a rede/storage moram no realdata.
describe("canVerify", () => {
  const WINDOW = 60_000;

  it("primeira verificação (sem histórico) é sempre liberada", () => {
    expect(canVerify(null, 1_000_000)).toBe(true);
  });

  it("dentro da janela de 60s é bloqueada", () => {
    expect(canVerify(1_000_000 - 59_999, 1_000_000)).toBe(false);
  });

  it("fora da janela é liberada", () => {
    expect(canVerify(1_000_000 - 60_001, 1_000_000)).toBe(true);
  });

  it("a fronteira exata dos 60s é liberada (>=, não >)", () => {
    expect(canVerify(1_000_000 - WINDOW, 1_000_000)).toBe(true);
  });

  it("relógio andando para trás (lastAt no futuro) bloqueia, nunca libera", () => {
    expect(canVerify(1_000_000 + 10_000, 1_000_000)).toBe(false);
  });

  it("storage corrompido (NaN) não trava o usuário para sempre", () => {
    expect(canVerify(Number("lixo"), 1_000_000)).toBe(true);
  });
});

describe("verifyMessage", () => {
  it("outcome ativo confirma a ativação", () => {
    expect(verifyMessage("ativo")).toBe("Pagamento confirmado! Sua assinatura está ativa.");
  });

  it("outcome pendente avisa que a ativação pode demorar", () => {
    expect(verifyMessage("pendente")).toBe(
      "Pagamento em processamento. A ativação pode levar alguns minutos.",
    );
  });

  it("outcome rejeitado aponta a regularização em Planos", () => {
    expect(verifyMessage("rejeitado")).toBe(
      "O Mercado Pago não aprovou esta assinatura. Regularize em Planos para religar o acesso.",
    );
  });

  it("outcome sem-cobranca pede contato com o suporte", () => {
    expect(verifyMessage("sem-cobranca")).toBe(
      "Nenhuma cobrança encontrada para este restaurante. Se você pagou, fale com o suporte.",
    );
  });

  it("outcome throttled cobra a espera de um minuto", () => {
    expect(verifyMessage("throttled")).toBe("Verificação repetida — aguarde um minuto.");
  });

  it("erro 502 fala do gateway fora do ar", () => {
    expect(verifyMessage("erro", 502)).toBe(
      "Não foi possível consultar o gateway agora. Tente novamente em instantes.",
    );
  });

  it("erro 409 reusa o texto de homologação do checkout (texto único)", () => {
    expect(verifyMessage("erro", 409)).toBe(
      "A assinatura online ainda está em homologação. Fale com o suporte para ativar seu plano.",
    );
  });

  it("erro 401 e 403 falam de permissão", () => {
    const message = "Sem permissão para verificar esta assinatura.";
    expect(verifyMessage("erro", 401)).toBe(message);
    expect(verifyMessage("erro", 403)).toBe(message);
  });

  it("erro 404 fala que a verificação não foi publicada", () => {
    expect(verifyMessage("erro", 404)).toBe(
      "A verificação ainda não foi publicada. Fale com o suporte.",
    );
  });

  it("sem status (falha de rede) cai na mensagem genérica", () => {
    expect(verifyMessage("erro")).toBe(
      "Não foi possível verificar agora. Tente novamente em instantes.",
    );
  });

  it("status inesperado (500) também cai na genérica", () => {
    expect(verifyMessage("erro", 500)).toBe(
      "Não foi possível verificar agora. Tente novamente em instantes.",
    );
  });
});

describe("verifyResultOutcome", () => {
  it("sem resultados (checked:false ou resposta vazia) é sem-cobranca", () => {
    expect(verifyResultOutcome([])).toBe("sem-cobranca");
  });

  it("authorized ativa", () => {
    expect(verifyResultOutcome(["authorized"])).toBe("ativo");
  });

  it("approved (caminho de pagamento avulso) também ativa", () => {
    expect(verifyResultOutcome(["approved"])).toBe("ativo");
  });

  it("pending é pendente", () => {
    expect(verifyResultOutcome(["pending"])).toBe("pendente");
  });

  it("cancelled/rejected é rejeitado", () => {
    expect(verifyResultOutcome(["cancelled", "rejected"])).toBe("rejeitado");
  });

  it("modo all com mistura: pendente vence rejeitado", () => {
    expect(verifyResultOutcome(["pending", "cancelled"])).toBe("pendente");
  });

  it("modo all com mistura: qualquer ativo vence tudo", () => {
    expect(verifyResultOutcome(["authorized", "pending"])).toBe("ativo");
  });
});

describe("verifyTone", () => {
  it("ativo e pendente são tom de sucesso; o resto é erro", () => {
    expect(verifyTone("ativo")).toBe("success");
    expect(verifyTone("pendente")).toBe("success");
    expect(verifyTone("rejeitado")).toBe("error");
    expect(verifyTone("sem-cobranca")).toBe("error");
    expect(verifyTone("throttled")).toBe("error");
    expect(verifyTone("erro")).toBe("error");
  });
});
