export interface PlanOffer {
  id: "basico" | "profissional";
  name: string;
  price: number;
  priceCurrency: "BRL";
  description: string;
  features: string[];
}

export const PLANS: PlanOffer[] = [
  {
    id: "basico",
    name: "Básico",
    price: 49.90,
    priceCurrency: "BRL",
    description: "O essencial para começar a atender melhor.",
    features: [
      "Até 15 mesas ativas",
      "Cardápio digital com QR Code",
      "Pedidos ilimitados*",
      "Painel da cozinha em tempo real",
    ],
  },
  {
    id: "profissional",
    name: "Profissional",
    price: 89.90,
    priceCurrency: "BRL",
    description: "Mais controle para quem quer ir além.",
    features: [
      "Mesas e QR Codes ilimitados*",
      "Comanda coletiva por pessoa",
      "Acessos para equipe com permissões",
      "Painéis de cozinha, caixa e gestão",
      "Suporte prioritário",
    ],
  },
];