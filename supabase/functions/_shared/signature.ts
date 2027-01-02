// Comparação de assinatura à prova de tempo (auditoria 2026-10-29, item 20).
//
// `expected === received` em JS encerra na primeira byte divergente: num HMAC
// de 64 chars hex, um atacante que cronometre a resposta isola o prefixo
// correto caractere a caractere. Aqui percorremos os DOIS valores inteiros
// sempre e acumulamos XOR - o tempo de execução não depende da posição da
// diferença. O comprimento ainda vaza (aceitável: são sempre 64 hex fixos).
//
// Usado por payments-webhook e plans-webhook na validação do v1= do MP.
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
