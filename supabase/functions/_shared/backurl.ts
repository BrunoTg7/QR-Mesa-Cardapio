// Validador do back_url do checkout do Mercado Pago (plans-checkout).
//
// Extraído para um módulo puro (sem Deno, sem rede) por dois motivos:
// 1. a regra passou a ter exceção de dev e precisa de teste - o vitest só
//    descobre casos em src/, e este arquivo é importado de lá;
// 2. o mesmo código roda dos dois lados: a edge function importa via
//    `../_shared/backurl.ts` e o teste via `src/lib/backurl.test.ts`.
//
// Produção: só HTTPS no próprio /planos (comportamento original mantido).
// Dev: `http://localhost` em qualquer porta também vale, porque o plano de
// desenvolvimento testa o fluxo de retorno no Vite. `http://` arbitrário
// continua recusado: o MP pode se recusar a redirecionar em produção para
// origens não-HTTPS (§7 da spec da reconciliação).
export function isAllowedCheckoutBackUrl(url: string): boolean {
  if (/^https:\/\/[^\s]+\/planos(\?|$)/.test(url)) return true;
  return /^http:\/\/localhost(:\d+)?\/planos(\?|$)/.test(url);
}
