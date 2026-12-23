// Agrupa rajadas de eventos (ex.: Realtime do painel) em uma única execução
// por chave a cada `delayMs`. O primeiro evento agenda a execução; os que
// chegam antes dela são absorvidos. Diferente de um debounce trailing puro,
// eventos contínuos não adiam a execução para sempre - a latência máxima
// fica limitada ao intervalo.
export function createCoalescer(delayMs: number) {
  const timers = new Map<string, number>();
  return {
    schedule(key: string, run: () => void): void {
      if (timers.has(key)) return;
      const id = window.setTimeout(() => {
        timers.delete(key);
        run();
      }, delayMs);
      timers.set(key, id);
    },
    clear(): void {
      for (const id of timers.values()) window.clearTimeout(id);
      timers.clear();
    },
  };
}
