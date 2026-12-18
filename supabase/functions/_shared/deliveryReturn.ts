// Validador do return_url do checkout do delivery (edge function
// delivery-checkout).
//
// Mesma ideia do _shared/backurl.ts (do checkout de assinatura), mas para o
// caminho de acompanhamento do pedido: /delivery/track/:token.
//
// A regra:
//   - o retorno é o MESMO pedido (o token da URL tem que ser o token do
//     pedido que o checkout está cobrando) — assim ninguém redireciona a
//     cobrança para a tela de outro pedido;
//   - produção só aceita HTTPS; em dev, http://localhost em qualquer porta
//     (o MP recusa redirecionar em produção para origem não-HTTPS).
//
// O host pode ser qualquer HTTPS: o app é multi-loja (o domínio é o da
// plataforma, não o da loja). O que não pode mudar é o CAMINHO — ele sempre
// aponta para o acompanhamento deste pedido.
export function isAllowedDeliveryReturnUrl(url: string, trackingToken: string): boolean {
  const pattern =
    /^(https:\/\/[^\s/]+|http:\/\/localhost(:\d+)?)\/delivery\/track\/([A-Za-z0-9-]+)(\?[^\s]*)?$/;
  const match = url.match(pattern);
  if (!match) return false;
  return match[3].toLowerCase() === trackingToken.toLowerCase();
}
