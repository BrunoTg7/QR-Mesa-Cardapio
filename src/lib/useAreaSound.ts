// Hook das telas com alerta sonoro (KDS, TV de pedidos, banner de chamada de
// garçom) - une as três cópias quase idênticas de "armar o áudio + bipar"
// numa só fonte:
//
//   - preferência por área no localStorage, LIGADA por padrão ("sempre
//     ligado"); o botão de cada tela desliga/religa e persiste a escolha;
//   - o navegador só libera áudio depois de um gesto - no mount a gente já
//     tenta destravar e, se o bloqueio segurou, o PRIMEIRO toque/clique na
//     tela liga o som sem precisar apertar nenhum botão;
//   - `beep()` só toca com som ligado E contexto destravado, no volume da
//     área (com audiça imediata ao trocar o volume).
import { useCallback, useEffect, useRef, useState } from "react";
import {
  armAlert,
  beepTwoTone,
  createAlertContext,
  readSoundPrefs,
  SOUND_PREFS_EVENT,
  writeSoundPrefs,
  VOLUME_GAINS,
  type SoundArea,
  type SoundPrefs,
  type SoundVolume,
} from "./sound";

export function useAreaSound(area: SoundArea) {
  const [prefs, setPrefs] = useState<SoundPrefs>(() => readSoundPrefs(area));
  const [armed, setArmed] = useState(false);
  const armedRef = useRef(false);
  const audioRef = useRef<AudioContext | null>(null);
  const prefsRef = useRef(prefs);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  // Outra instância do mesmo hook na página (aba Som das Configurações x
  // banner de chamadas) pode gravar a preferência: acompanha o evento para as
  // duas ficarem com o mesmo estado.
  useEffect(() => {
    if (!SOUND_PREFS_EVENT) return;
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<{ area?: SoundArea; prefs?: SoundPrefs }>).detail;
      if (!detail || detail.area !== area || !detail.prefs) return;
      prefsRef.current = detail.prefs;
      setPrefs(detail.prefs);
    };
    window.addEventListener(SOUND_PREFS_EVENT, sync);
    return () => window.removeEventListener(SOUND_PREFS_EVENT, sync);
  }, [area]);

  const arm = useCallback(async (): Promise<boolean> => {
    if (!audioRef.current) audioRef.current = createAlertContext();
    const ctx = audioRef.current;
    if (!ctx) return false;
    const ok = await armAlert(ctx);
    if (ok) {
      armedRef.current = true;
      setArmed(true);
    }
    return ok;
  }, []);

  // Tenta destravar no mount (normalmente bloqueado antes de qualquer gesto)
  // e deixa um listener único de pointerdown/keydown: o primeiro toque liga
  // o som - é o "sempre ligado" dentro do que a política de autoplay permite.
  useEffect(() => {
    if (!prefsRef.current.on) return;
    void arm();
    const unlock = () => {
      if (prefsRef.current.on) void arm();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [arm]);

  const toggle = useCallback(async () => {
    const next: SoundPrefs = { ...prefsRef.current, on: !prefsRef.current.on };
    prefsRef.current = next;
    setPrefs(next);
    writeSoundPrefs(area, next);
    if (next.on) {
      await arm();
    } else {
      armedRef.current = false;
      setArmed(false);
    }
  }, [area, arm]);

  const setVolume = useCallback(
    (volume: SoundVolume) => {
      const next: SoundPrefs = { ...prefsRef.current, volume };
      prefsRef.current = next;
      setPrefs(next);
      writeSoundPrefs(area, next);
      // Audiça na troca: o próprio clique é o gesto que destrava o áudio.
      if (!next.on) return;
      void arm().then((ok) => {
        if (ok && audioRef.current) beepTwoTone(audioRef.current, VOLUME_GAINS[volume]);
      });
    },
    [area, arm],
  );

  const test = useCallback(async () => {
    if (!prefsRef.current.on) return;
    const ok = await arm();
    if (ok && audioRef.current) {
      beepTwoTone(audioRef.current, VOLUME_GAINS[prefsRef.current.volume]);
    }
  }, [arm]);

  const beep = useCallback(() => {
    const ctx = audioRef.current;
    if (!ctx || !armedRef.current || !prefsRef.current.on) return;
    if (ctx.state === "suspended") {
      void ctx.resume().then(() => {
        if (prefsRef.current.on) beepTwoTone(ctx, VOLUME_GAINS[prefsRef.current.volume]);
      });
      return;
    }
    beepTwoTone(ctx, VOLUME_GAINS[prefsRef.current.volume]);
  }, []);

  return { prefs, armed, toggle, setVolume, test, beep };
}
