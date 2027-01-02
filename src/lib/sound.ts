// Fase 1: alertas sonoros compartilhados - a TV de pedidos (item 2) e o
// banner do painel (item 3) tocam o mesmo aviso. Helpers puros, SEM estado
// de módulo: cada componente guarda o próprio AudioContext num ref (um
// contexto por tela, destravado com o gesto do usuário).

// Cria o contexto de áudio (com fallback webkit antigo). Null quando o
// navegador não tem Web Audio - aí a tela segue sem beep, sem quebrar.
export function createAlertContext(): AudioContext | null {
  const Ctor =
    window.AudioContext ??
    (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

// Destrava o contexto com o gesto do usuário (política de autoplay): sem
// isso o navegador mantém o contexto suspenso e o beep não toca. Devolve se
// o áudio está liberado - quem chama só emite o som com `true`.
export async function armAlert(ctx: AudioContext | null): Promise<boolean> {
  if (!ctx) return false;
  try {
    await ctx.resume();
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Preferências de som por área (P4, 2026-12-24): ligado/desligado + volume.
// Por aparelho (localStorage) - a TV e a cozinha são telas/device diferentes,
// e a escolha de uma não pode pisar na outra. Ligado por padrão ("sempre
// ligado"): o destravamento do áudio em si é papel do useAreaSound (o
// navegador só libera depois de um toque/clique na tela).
// ---------------------------------------------------------------------------

export type SoundArea = "kitchen" | "tv" | "waiter";
export type SoundVolume = "baixo" | "medio" | "alto";
export type SoundPrefs = { on: boolean; volume: SoundVolume };

export const DEFAULT_SOUND_PREFS: SoundPrefs = { on: true, volume: "alto" };

// Ganhos em escala de amplitude. O "alto" (0.9) é o padrão; o "baixo" fica
// bem mais discreto (0.08) para a diferença entre os três níveis ser audível
// de verdade em alto-falantes pequenos. (Antes 0.35/0.55/0.8 soavam quase
// iguais no volume máximo do aparelho.)
export const VOLUME_GAINS: Record<SoundVolume, number> = {
  baixo: 0.08,
  medio: 0.32,
  alto: 0.9,
};

const SOUND_PREF_KEYS: Record<SoundArea, string> = {
  kitchen: "qrmesa:sound:kitchen",
  tv: "qrmesa:sound:tv",
  waiter: "qrmesa:sound:waiter",
};

// Avisa as outras instâncias do hook na mesma página (ex.: a aba Som das
// Configurações e o banner de chamadas montado no shell) que a preferência
// daquela área mudou no localStorage.
export const SOUND_PREFS_EVENT = "qrmesa:sound-prefs";

export function readSoundPrefs(area: SoundArea): SoundPrefs {
  try {
    const raw = window.localStorage.getItem(SOUND_PREF_KEYS[area]);
    if (!raw) return DEFAULT_SOUND_PREFS;
    const parsed = JSON.parse(raw) as Partial<SoundPrefs>;
    return {
      on: typeof parsed.on === "boolean" ? parsed.on : DEFAULT_SOUND_PREFS.on,
      volume:
        parsed.volume && parsed.volume in VOLUME_GAINS
          ? (parsed.volume as SoundVolume)
          : DEFAULT_SOUND_PREFS.volume,
    };
  } catch {
    return DEFAULT_SOUND_PREFS;
  }
}

export function writeSoundPrefs(area: SoundArea, prefs: SoundPrefs): void {
  try {
    window.localStorage.setItem(SOUND_PREF_KEYS[area], JSON.stringify(prefs));
  } catch {
    // Modo privado/quota: o som funciona, só não persiste entre sessões.
  }
  try {
    window.dispatchEvent(
      new CustomEvent(SOUND_PREFS_EVENT, { detail: { area, prefs } }),
    );
  } catch {
    // Sem CustomEvent (ambiente muito antigo): segue sem sincronizar a página.
  }
}

// Dois bipes curtos (Lá5 → Dó6) - nota alta o bastante para cortar o ruído
// do salão sem ser agressiva. Chame com o contexto já destravado. `peak` vem
// de VOLUME_GAINS (padrão: o mais forte).
export function beepTwoTone(ctx: AudioContext, peak = VOLUME_GAINS.alto): void {
  const start = ctx.currentTime;
  [880, 1108.73].forEach((frequency, index) => {
    const at = start + index * 0.18;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.18);
  });
}
