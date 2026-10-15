// Janelas de venda (S4). Puro, sem DOM: os casos que já derrubaram produção
// de cardápio programado são meia-noite cruzada e lixo vindo do jsonb.
import { describe, expect, it } from "vitest";
import { isOpenNow, normalizeWindows, windowLabel } from "./schedule";

// 2026-01-05 é uma segunda-feira (day 1).
const monday = (hours: number, minutes = 0) => new Date(2026, 0, 5, hours, minutes);
const sunday = (hours: number, minutes = 0) => new Date(2026, 0, 4, hours, minutes);

describe("normalizeWindows", () => {
  it("sem agendamento é sempre à venda", () => {
    expect(isOpenNow([])).toBe(true);
  });

  it("descarta janela com dia inválido, hora malformada ou estrutura torta", () => {
    const raw = [
      { days: [9], from: "11:00", to: "15:00" }, // dia 9 fora de 0-6 -> janela cai
      { days: [], from: "11:00", to: "15:00" }, // sem dia nenhum
      { days: [1], from: "25:00", to: "15:00" }, // hora impossível
      { days: [1], from: "11:00", to: "15:61" }, // minuto impossível
      { days: [1], from: 11, to: "15:00" }, // não é string
      "lixo", // não é objeto
      { days: [1, 9], from: "11:00", to: "15:00" }, // dia inválido some, o válido fica
      { days: [2], from: "11:00", to: "15:00" }, // válida
    ];
    expect(normalizeWindows(raw)).toEqual([
      { days: [1], from: "11:00", to: "15:00" },
      { days: [2], from: "11:00", to: "15:00" },
    ]);
  });

  it("deduplica e ordena dias", () => {
    const [first] = normalizeWindows([{ days: [5, 1, 5], from: "10:00", to: "12:00" }]);
    expect(first?.days).toEqual([1, 5]);
  });
});

describe("isOpenNow", () => {
  const segSex = [{ days: [1, 2, 3, 4, 5], from: "11:00", to: "15:00" }];

  it("aberto dentro da janela do dia, fechado fora dela e no fim de semana", () => {
    expect(isOpenNow(segSex, monday(12))).toBe(true);
    expect(isOpenNow(segSex, monday(10, 59))).toBe(false);
    expect(isOpenNow(segSex, monday(15, 1))).toBe(false);
    expect(isOpenNow(segSex, sunday(12))).toBe(false);
  });

  it("cruza a meia-noite: Sex→Sáb 17:00–02:00 vale na madrugada de sábado", () => {
    const night = [{ days: [5, 6], from: "17:00", to: "02:00" }];
    expect(isOpenNow(night, new Date(2026, 0, 9, 18))).toBe(true); // sexta à noite abre
    expect(isOpenNow(night, monday(18))).toBe(false); // segunda não é dia
    expect(isOpenNow(night, monday(1))).toBe(false); // ontem (dom) não está nos dias
    expect(isOpenNow(night, sunday(1))).toBe(true); // ontem foi sábado, que abre
  });

  it("janela que atravessa a meia-noite continua aberta na própria tarde", () => {
    const night = [{ days: [1], from: "17:00", to: "02:00" }];
    expect(isOpenNow(night, monday(18))).toBe(true);
    expect(isOpenNow(night, monday(1))).toBe(false); // ontem domingo não abre
  });
});

describe("windowLabel", () => {
  it("resume o período corrido e o fim de semana como o painel mostra", () => {
    expect(windowLabel({ days: [1, 2, 3, 4, 5], from: "11:00", to: "15:00" })).toBe(
      "Seg–Sex · 11:00–15:00",
    );
    expect(windowLabel({ days: [0, 6], from: "18:00", to: "23:30" })).toBe(
      "Sáb e Dom · 18:00–23:30",
    );
    expect(windowLabel({ days: [0, 1, 2, 3, 4, 5, 6], from: "08:00", to: "22:00" })).toBe(
      "Todos · 08:00–22:00",
    );
    expect(windowLabel({ days: [3], from: "12:00", to: "14:00" })).toBe("Qua · 12:00–14:00");
  });

  it("janela inválida vira string vazia, nunca 'undefined'", () => {
    expect(windowLabel({ days: [], from: "12:00", to: "14:00" })).toBe("");
  });
});
