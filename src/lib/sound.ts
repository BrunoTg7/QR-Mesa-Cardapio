// Fase 1: alertas sonoros compartilhados — a TV de pedidos (item 2) e o
// banner do painel (item 3) tocam o mesmo aviso. Helpers puros, SEM estado
// de módulo: cada componente guarda o próprio AudioContext num ref (um
// contexto por tela, destravado com o gesto do usuário).

// Cria o contexto de áudio (com fallback webkit antigo). Null quando o
// navegador não tem Web Audio — aí a tela segue sem beep, sem quebrar.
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
// o áudio está liberado — quem chama só emite o som com `true`.
export async function armAlert(ctx: AudioContext | null): Promise<boolean> {
  if (!ctx) return false;
  try {
    await ctx.resume();
    return true;
  } catch {
    return false;
  }
}

// Dois bipes curtos (Lá5 → Dó6) — nota alta o bastante para cortar o ruído
// do salão sem ser agressiva. Chame com o contexto já destravado.
export function beepTwoTone(ctx: AudioContext): void {
  const start = ctx.currentTime;
  [880, 1108.73].forEach((frequency, index) => {
    const at = start + index * 0.18;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.18);
  });
}
