// Predicado único de ativação (D16) + helpers de plano (Fase 4).
// É a função mais perigosa do front: errar aqui é deixar cliente bloqueado
// sem motivo ou dar painel de graça — por isso a matriz inteira de estados.
import { describe, expect, it } from "vitest";
import {
  BASIC_TABLE_LIMIT,
  planLabel,
  planPrice,
  planPriceLabel,
  subscriptionState,
  tableLimit,
  tableLimitMessage,
  trialDaysLeft,
  trialEndsIn,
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
