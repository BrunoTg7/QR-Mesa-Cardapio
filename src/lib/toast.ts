// Toasts globais (auditoria 2026-10-29, item 12): substituem os 27
// `window.alert` espalhados pelo painel. O alert nativo trava a UI inteira,
// não tem estilo e não passa por leitor de tela de forma consistente - o
// toast é um item da lista, some sozinho e o viewport anuncia via aria-live.
//
// Store de módulo (sem contexto React): o componente usa useSyncExternalStore
// e qualquer arquivo chama toast() direto - inclusive callbacks que não têm
// acesso a props/contexto (handlers de menu, saves de formulário).
export type ToastTone = "info" | "error" | "success";
export type ToastItem = { id: number; message: string; tone: ToastTone };

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

const emit = () => listeners.forEach((listener) => listener());

export function toast(message: string, tone: ToastTone = "info", durationMs = 4500): number {
  const id = nextId;
  nextId += 1;
  items = [...items, { id, message, tone }];
  emit();
  if (durationMs > 0)
    timers.set(
      id,
      setTimeout(() => dismissToast(id), durationMs),
    );
  return id;
}

export function dismissToast(id: number): void {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
  if (!items.some((item) => item.id === id)) return;
  items = items.filter((item) => item.id !== id);
  emit();
}

export function getToasts(): ToastItem[] {
  return items;
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Zera a lista (uso nos testes). */
export function clearToasts(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  if (items.length === 0) return;
  items = [];
  emit();
}

// ---------------------------------------------------------------------------
// Erros técnicos crus (o mesmo item 12): muitos handlers interpolam
// `error.message` cru do Postgres/PostgREST ("duplicate key value violates
// constraint...") direto na UI. A regra: se a mensagem parece técnica, some
// o fallback amigável; se já está em pt-BR (as traduções do realdata passam
// aqui), deixa como está.
// ---------------------------------------------------------------------------
const TECHNICAL_ERROR =
  /violates|constraint|column\s|relation\s|syntax error|permission denied|duplicate key|row-level|policy|uuid|jsonb|foreign key|supabase|postgres|pgrst|does not exist|could not find|schema cache|\bat least \d/i;

export function friendlyError(
  error: string | null | undefined,
  fallback = "Não foi possível concluir a operação. Tente de novo.",
): string {
  if (!error || !error.trim()) return fallback;
  return TECHNICAL_ERROR.test(error) ? fallback : error;
}
