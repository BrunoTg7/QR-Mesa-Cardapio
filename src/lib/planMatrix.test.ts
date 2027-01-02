// Matriz oficial de planos (D5). A landing e o gate do garçom leem DAQUI -
// se o marketing prometer algo que o servidor não libera, este teste quebra.
import { describe, expect, it } from "vitest";
import {
  PLAN_MATRIX,
  isStaffOnlyFeature,
  planFeatureEnabled,
  planFeatureLabels,
} from "./planMatrix";

describe("planMatrix - regras da decisão do dono (opção A refinada)", () => {
  it("TV, chamar garçom, delivery e adicionais vêm nos DOIS planos", () => {
    for (const feature of ["tv", "chamar_garcom", "delivery", "adicionais"]) {
      expect(planFeatureEnabled("basico", feature)).toBe(true);
      expect(planFeatureEnabled("profissional", feature)).toBe(true);
    }
  });

  it("pedido pelo garçom é SÓ do Profissional", () => {
    expect(planFeatureEnabled("basico", "staff_order")).toBe(false);
    expect(planFeatureEnabled("profissional", "staff_order")).toBe(true);
    expect(isStaffOnlyFeature("staff_order")).toBe(true);
  });

  it("mesas ativas são ilimitadas nos dois planos (decisão do dono 26/12/2026)", () => {
    const mesas = PLAN_MATRIX.find((row) => row.id === "mesas");
    expect(mesas?.basico).toBe("Ilimitado");
    expect(mesas?.profissional).toBe("Ilimitado");
  });

  it("plano desconhecido cai no Básico (fail-open dos resources liberados)", () => {
    expect(planFeatureEnabled("desconhecido", "tv")).toBe(true);
    expect(planFeatureEnabled("desconhecido", "staff_order")).toBe(false);
  });

  it("os rótulos do planoderivam da matriz (nada digitado à mão)", () => {
    const basico = planFeatureLabels("basico");
    const profissional = planFeatureLabels("profissional");
    expect(basico).toContain("TV de pedidos");
    expect(profissional).toContain("TV de pedidos");
    expect(basico).not.toContain("Pedido feito pelo garçom");
    expect(profissional).toContain("Pedido feito pelo garçom");
    // O Profissional tem TUDO que o Básico tem (e ainda mais)
    for (const label of basico) {
      expect(profissional).toContain(label);
    }
  });

  it("toda linha da matriz tem rótulo e valor nos dois planos", () => {
    for (const row of PLAN_MATRIX) {
      expect(row.label.length).toBeGreaterThan(0);
      expect(row.basico.length).toBeGreaterThan(0);
      expect(row.profissional.length).toBeGreaterThan(0);
    }
  });
});
