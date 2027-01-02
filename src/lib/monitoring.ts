// Monitoria de erros (Fase 6 do plano de produção).
//
// Regra de projeto: o SDK do Sentry é carregado por import DINÂMICO e só se
// `VITE_SENTRY_DSN` estiver preenchida. Sem DSN (dev, CI, ambientes sem
// monitoria) o módulo nem é baixado - o bundle continua igual ao de antes.
//
// O resto do código nunca importa "@sentry/react" direto: chama
// `captureError`/`captureMessage` daqui. Se um dia trocarmos de provedor,
// muda-se este arquivo e nada mais.
//
// Setup manual (não faz parte do deploy):
//   1. Criar conta gratuita em sentry.io → projeto "JavaScript (React)"
//   2. Copiar a DSN e colocar como VITE_SENTRY_DSN na Vercel + no .env local
//   3. Redeploy (as envs do Vite são embutidas no build)

const DSN = import.meta.env.VITE_SENTRY_DSN as string | undefined;

type SentryModule = typeof import("@sentry/react");

let sentry: Promise<SentryModule | null> | null = null;

/** Inicializa a monitoria. Chamar uma vez no entrypoint, antes do render. */
export function initMonitoring(): void {
  if (!DSN) return; // sem DSN: nada é carregado nem reportado
  sentry = import("@sentry/react")
    .then((Sentry) => {
      Sentry.init({
        dsn: DSN,
        environment: import.meta.env.MODE,
        // 10% das transações, o suficiente pra ver padrão sem estourar a cota
        tracesSampleRate: 0.1,
        // Replay desligado por padrão (LGPD): evita captura de DOM sem consentimento explícito
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
      });
      return Sentry;
    })
    .catch(() => null);
}

/**
 * Reporta uma exceção. Silenciosa por design: se a monitoria não está ligada
 * (sem DSN, ou SDK ainda carregando), o erro só se perde - nunca derruba o
 * fluxo do produto por causa de telemetria.
 */
export async function captureError(
  error: unknown,
  context?: Record<string, unknown>,
): Promise<void> {
  if (!sentry) return;
  const Sentry = await sentry;
  if (!Sentry) return;
  Sentry.captureException(error, context ? { extra: context } : undefined);
}

/** Reporta uma mensagem informativa (ex.: webhook recusado, RPC indisponível). */
export async function captureMessage(
  message: string,
  level: "info" | "warning" = "info",
): Promise<void> {
  if (!sentry) return;
  const Sentry = await sentry;
  if (!Sentry) return;
  Sentry.captureMessage(message, level);
}

/** Só pra UI/teste saberem se a monitoria está ativa neste ambiente. */
export function isMonitoringEnabled(): boolean {
  return Boolean(DSN);
}
