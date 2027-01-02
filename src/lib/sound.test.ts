// Som (P4, 2026-12-24): preferências por área no localStorage (ligado por
// padrão, volume alto - mais forte que o ganho antigo de 0.3), beep com pico
// ajustável e o hook useAreaSound que libera o áudio no primeiro toque
// (política de autoplay dos navegadores) e persiste a escolha de cada tela.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  DEFAULT_SOUND_PREFS,
  VOLUME_GAINS,
  beepTwoTone,
  readSoundPrefs,
  writeSoundPrefs,
} from "./sound";
import { useAreaSound } from "./useAreaSound";

const stubAudio = () => {
  const createOscillator = vi.fn(() => ({
    type: "",
    frequency: { value: 0 },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }));
  const gainRamp = vi.fn();
  const createGain = vi.fn(() => ({
    gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: gainRamp },
    connect: vi.fn(),
  }));
  const resume = vi.fn(async () => {});
  class FakeAudioContext {
    currentTime = 0;
    destination = {};
    createOscillator = createOscillator;
    createGain = createGain;
    resume = resume;
  }
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
  return { createOscillator, createGain, gainRamp, resume };
};

afterEach(() => {
  delete (window as unknown as { AudioContext?: unknown }).AudioContext;
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("preferências de som por área", () => {
  it("sem nada salvo: ligado no volume alto (o mais forte)", () => {
    expect(DEFAULT_SOUND_PREFS).toEqual({ on: true, volume: "alto" });
    expect(readSoundPrefs("kitchen")).toEqual({ on: true, volume: "alto" });
  });

  it("salva e relê por área (chaves separadas)", () => {
    writeSoundPrefs("tv", { on: false, volume: "baixo" });
    expect(readSoundPrefs("tv")).toEqual({ on: false, volume: "baixo" });
    expect(readSoundPrefs("kitchen")).toEqual({ on: true, volume: "alto" });
  });

  it("lixo no localStorage cai no padrão", () => {
    window.localStorage.setItem("qrmesa:sound:waiter", "{ inválido");
    expect(readSoundPrefs("waiter")).toEqual(DEFAULT_SOUND_PREFS);
    window.localStorage.setItem(
      "qrmesa:sound:waiter",
      JSON.stringify({ on: "sim", volume: "turbo" }),
    );
    expect(readSoundPrefs("waiter")).toEqual(DEFAULT_SOUND_PREFS);
  });

  it("volumes em ordem: baixo < médio < alto, e alto supera o ganho antigo (0.3)", () => {
    expect(VOLUME_GAINS.baixo).toBeLessThan(VOLUME_GAINS.medio);
    expect(VOLUME_GAINS.medio).toBeLessThan(VOLUME_GAINS.alto);
    expect(VOLUME_GAINS.alto).toBeGreaterThan(0.3);
  });
});

describe("beepTwoTone", () => {
  it("dois tons no pico do volume (padrão: alto)", () => {
    const { createOscillator, gainRamp } = stubAudio();
    beepTwoTone(new AudioContext());
    expect(createOscillator).toHaveBeenCalledTimes(2); // Lá5 → Dó6
    expect(gainRamp).toHaveBeenCalledWith(VOLUME_GAINS.alto, expect.any(Number));
  });

  it("respeita o pico customizado (volume baixo)", () => {
    const { gainRamp } = stubAudio();
    beepTwoTone(new AudioContext(), VOLUME_GAINS.baixo);
    expect(gainRamp).toHaveBeenCalledWith(VOLUME_GAINS.baixo, expect.any(Number));
  });
});

describe("useAreaSound", () => {
  it("começa ligado no alto (preferência padrão)", async () => {
    stubAudio();
    const { result } = renderHook(() => useAreaSound("kitchen"));
    await act(async () => {});
    expect(result.current.prefs).toEqual({ on: true, volume: "alto" });
  });

  it("toggle desliga, persiste e o beep vira no-op", async () => {
    const { createOscillator } = stubAudio();
    const { result } = renderHook(() => useAreaSound("tv"));
    await act(async () => {});
    await act(async () => {
      await result.current.toggle();
    });
    expect(result.current.prefs.on).toBe(false);
    expect(readSoundPrefs("tv").on).toBe(false);
    act(() => {
      result.current.beep();
    });
    expect(createOscillator).not.toHaveBeenCalled();
  });

  it("re-ligar volta a tocar o beep", async () => {
    const { createOscillator } = stubAudio();
    const { result } = renderHook(() => useAreaSound("tv"));
    await act(async () => {});
    await act(async () => {
      await result.current.toggle(); // off
      await result.current.toggle(); // on
    });
    act(() => {
      result.current.beep();
    });
    expect(createOscillator).toHaveBeenCalledTimes(2);
  });

  it("setVolume persiste e faz a audiça no novo nível", async () => {
    const { gainRamp } = stubAudio();
    const { result } = renderHook(() => useAreaSound("waiter"));
    await act(async () => {});
    await act(async () => {
      result.current.setVolume("baixo");
    });
    expect(readSoundPrefs("waiter").volume).toBe("baixo");
    expect(gainRamp).toHaveBeenCalledWith(VOLUME_GAINS.baixo, expect.any(Number));
  });

  it("test() toca o bipe no volume salvo (baixo ≠ alto)", async () => {
    const { gainRamp } = stubAudio();
    const { result } = renderHook(() => useAreaSound("kitchen"));
    await act(async () => {});
    await act(async () => {
      result.current.setVolume("baixo");
    });
    gainRamp.mockClear();
    await act(async () => {
      await result.current.test();
    });
    expect(gainRamp).toHaveBeenCalledWith(VOLUME_GAINS.baixo, expect.any(Number));
    expect(VOLUME_GAINS.baixo).toBeLessThan(VOLUME_GAINS.alto / 4);
  });

  it("sincroniza a preferência entre instâncias da mesma área", async () => {
    stubAudio();
    const a = renderHook(() => useAreaSound("waiter"));
    const b = renderHook(() => useAreaSound("waiter"));
    await act(async () => {});
    act(() => {
      a.result.current.setVolume("medio");
    });
    expect(b.result.current.prefs.volume).toBe("medio");
    await act(async () => {
      await a.result.current.toggle();
    });
    expect(b.result.current.prefs.on).toBe(false);
  });

  it("escuta o primeiro toque/clique para liberar o áudio (autoplay)", () => {
    stubAudio();
    const spy = vi.spyOn(window, "addEventListener");
    renderHook(() => useAreaSound("kitchen"));
    const events = spy.mock.calls.map(([name]) => name);
    expect(events).toContain("pointerdown");
    expect(events).toContain("keydown");
  });

  it("com som desligado não instala a escuta de destravamento", () => {
    writeSoundPrefs("kitchen", { on: false, volume: "medio" });
    const spy = vi.spyOn(window, "addEventListener");
    renderHook(() => useAreaSound("kitchen"));
    const events = spy.mock.calls.map(([name]) => name);
    expect(events).not.toContain("pointerdown");
  });
});
