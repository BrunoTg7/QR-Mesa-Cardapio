import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanCep,
  displayAddress,
  formatAddress,
  formatCep,
  formatCity,
  formatHoursText,
  fullDisplayAddress,
  lookupCep,
  normalizeSocialLinks,
  normalizeSocialUrl,
  parseAddress,
  parseHoursText,
  socialLinksForDisplay,
  WEEK_DAYS,
  type WeeklySchedule,
} from "./profile";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("horário de funcionamento", () => {
  it("interpreta o exemplo da página pública e devolve o mesmo texto", () => {
    const text = "Seg a Sex, 18h às 23h · Sáb e Dom, 12h às 23h";
    const schedule = parseHoursText(text);
    expect(schedule).not.toBeNull();
    expect(schedule?.mon).toEqual({ open: true, from: "18:00", to: "23:00" });
    expect(schedule?.fri).toEqual({ open: true, from: "18:00", to: "23:00" });
    expect(schedule?.sat).toEqual({ open: true, from: "12:00", to: "23:00" });
    expect(schedule?.sun).toEqual({ open: true, from: "12:00", to: "23:00" });
    expect(formatHoursText(schedule!)).toBe(text);
  });

  it("interpreta dias alternados, minutos e faixa única", () => {
    const alternado = parseHoursText("Seg, Qua e Sex, 18h30 às 23h");
    expect(alternado?.mon.open).toBe(true);
    expect(alternado?.tue.open).toBe(false);
    expect(alternado?.wed).toEqual({ open: true, from: "18:30", to: "23:00" });
    expect(alternado?.thu.open).toBe(false);
    expect(alternado?.fri.open).toBe(true);
    expect(formatHoursText(alternado!)).toBe(
      "Seg, 18h30 às 23h · Ter, fechado · Qua, 18h30 às 23h · Qui, fechado · Sex, 18h30 às 23h · Sáb e Dom, fechado",
    );

    const todos = parseHoursText("Todos os dias, 11h às 23h");
    expect(todos?.sun).toEqual({ open: true, from: "11:00", to: "23:00" });
    expect(formatHoursText(todos!)).toBe("Todos os dias, 11h às 23h");
  });

  it("aceita separador ponto e vírgula e horários com dois-pontos", () => {
    const schedule = parseHoursText("Seg a Sex, 18:00 às 23:00; Sáb e Dom, 12:00 às 15:00");
    expect(schedule?.tue).toEqual({ open: true, from: "18:00", to: "23:00" });
    expect(schedule?.sat).toEqual({ open: true, from: "12:00", to: "15:00" });
  });

  it("devolve null para texto que não reconhece", () => {
    expect(parseHoursText("")).toBeNull();
    expect(parseHoursText("Só à noite")).toBeNull();
    expect(parseHoursText("Seg a Sex, 18h")).toBeNull();
  });

  it("formata todos os dias fechados", () => {
    const closed = Object.fromEntries(
      WEEK_DAYS.map((day) => [day.key, { open: false, from: "18:00", to: "23:00" }]),
    ) as WeeklySchedule;
    expect(formatHoursText(closed)).toBe("Fechado");
    expect(parseHoursText("Fechado")).toEqual(closed);
  });
});

describe("redes sociais", () => {
  it("normaliza @perfil, domínio e URL completa", () => {
    expect(normalizeSocialUrl("instagram", "@santa.terezinha")).toBe(
      "https://instagram.com/santa.terezinha",
    );
    expect(normalizeSocialUrl("facebook", "facebook.com/santateresinha")).toBe(
      "https://facebook.com/santateresinha",
    );
    expect(normalizeSocialUrl("tiktok", "https://www.tiktok.com/@loja")).toBe(
      "https://www.tiktok.com/@loja",
    );
    expect(normalizeSocialUrl("youtube", "@canal")).toBe("https://youtube.com/@canal");
    expect(normalizeSocialUrl("instagram", "   ")).toBe("");
    expect(normalizeSocialUrl("instagram", "javascript:alert(1)")).toBe("");
  });

  it("ignora campos inválidos e monta só as redes preenchidas", () => {
    const links = normalizeSocialLinks({
      instagram: "@loja",
      facebook: 42,
      tiktok: "tiktok.com/@loja",
    });
    expect(links).toEqual({
      instagram: "https://instagram.com/loja",
      facebook: "",
      tiktok: "https://tiktok.com/@loja",
      youtube: "",
    });
    expect(socialLinksForDisplay(links).map((item) => item.key)).toEqual(["instagram", "tiktok"]);
    expect(socialLinksForDisplay(null)).toEqual([]);
  });
});

describe("endereço e CEP", () => {
  it("mascara e limpa CEP", () => {
    expect(cleanCep("01310-100")).toBe("01310100");
    expect(formatCep("01310100")).toBe("01310-100");
    expect(formatCep("01310")).toBe("01310");
  });

  it("interpreta o endereço legado e remonta no mesmo formato", () => {
    const parts = parseAddress("Rua das Flores, 120 - Centro", "São Paulo");
    expect(parts.street).toBe("Rua das Flores");
    expect(parts.number).toBe("120");
    expect(parts.neighborhood).toBe("Centro");
    expect(parts.city).toBe("São Paulo");
    expect(formatAddress(parts)).toBe("Rua das Flores, 120 - Centro");
  });

  it("separa cidade e UF quando a cidade já vem formatada", () => {
    const parts = parseAddress("Av. Brasil, 50 - Jardim", "Campinas/SP");
    expect(parts.city).toBe("Campinas");
    expect(parts.state).toBe("SP");
    expect(formatCity(parts.city, parts.state)).toBe("Campinas/SP");
  });

  it("exibe endereço completo sem duplicar a cidade", () => {
    expect(displayAddress("Rua A, 10 - Centro", "São Paulo")).toBe(
      "Rua A, 10 - Centro - São Paulo",
    );
    expect(displayAddress("Rua A, 10 - Centro - São Paulo", "São Paulo")).toBe(
      "Rua A, 10 - Centro - São Paulo",
    );
    expect(fullDisplayAddress("Rua A, 10 - Centro", "São Paulo", "01310-100")).toBe(
      "Rua A, 10 - Centro - São Paulo · CEP 01310-100",
    );
  });
});

describe("lookupCep", () => {
  it("preenche os campos a partir do ViaCEP", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        logradouro: "Avenida Paulista",
        bairro: "Bela Vista",
        localidade: "São Paulo",
        uf: "SP",
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(lookupCep("01310-100")).resolves.toEqual({
      ok: true,
      street: "Avenida Paulista",
      neighborhood: "Bela Vista",
      city: "São Paulo",
      state: "SP",
    });
    expect(fetchMock).toHaveBeenCalledWith("https://viacep.com.br/ws/01310100/json/");
  });

  it("explica CEP não encontrado e falha de rede", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ erro: true }) })),
    );
    await expect(lookupCep("00000-000")).resolves.toMatchObject({ ok: false });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    await expect(lookupCep("01310-100")).resolves.toMatchObject({ ok: false });
  });

  it("recusa CEP incompleto sem chamar a rede", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(lookupCep("123")).resolves.toEqual({
      ok: false,
      error: "Informe um CEP com 8 dígitos.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
