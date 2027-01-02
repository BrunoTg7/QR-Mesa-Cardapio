// Páginas legais da plataforma (/termos, /privacidade, /reembolso) e
// fonte única de identificação da empresa (via env VITE_COMPANY_*).
import { ArrowRight } from "lucide-react";

export const COMPANY_INFO = {
  name: (import.meta.env.VITE_COMPANY_NAME as string | undefined)?.trim() || "",
  cnpj: (import.meta.env.VITE_COMPANY_CNPJ as string | undefined)?.trim() || "",
  address: (import.meta.env.VITE_COMPANY_ADDRESS as string | undefined)?.trim() || "",
  contactEmail: (import.meta.env.VITE_CONTACT_EMAIL as string | undefined)?.trim() || "",
  dpoEmail: (import.meta.env.VITE_DPO_EMAIL as string | undefined)?.trim() || "",
};

export const hasCompanyInfo = Boolean(
  COMPANY_INFO.name && COMPANY_INFO.cnpj && COMPANY_INFO.address && COMPANY_INFO.contactEmail,
);

type LegalSection = { title: string; text: string; items?: string[] };
type LegalDoc = { title: string; subtitle: string; updated: string; sections: LegalSection[] };

const legal: Record<"/termos" | "/privacidade" | "/reembolso", LegalDoc> = {
  "/termos": {
    title: "Termos de Uso",
    subtitle: "Condições gerais para utilizar a plataforma QR Mesa Cardápio.",
    updated: "dezembro de 2026",
    sections: [
      {
        title: "1. Aceitação dos termos",
        text: "Ao criar uma conta ou utilizar a plataforma QR Mesa Cardápio, o estabelecimento concorda integralmente com estes Termos de Uso e com a Política de Privacidade. Quem contrata em nome de uma empresa declara possuir poderes para representá-la. Se você não concordar com alguma condição, não utilize a plataforma. O uso continuado após eventuais atualizações deste documento significa aceitação da nova versão.",
      },
      {
        title: "2. Sobre o serviço e identificação",
        text: `${hasCompanyInfo ? `${COMPANY_INFO.name} (CNPJ ${COMPANY_INFO.cnpj}, ${COMPANY_INFO.address}) opera o ` : "O "}QR Mesa Cardápio, uma plataforma SaaS de cardápio digital, pedidos por QR Code na mesa, delivery próprio e gestão de comandas/balcão para estabelecimentos. O restaurante é integralmente responsável pelos produtos, preços, disponibilidade dos itens, preparo, entrega, emissão fiscal e atendimento ao consumidor final. Estes Termos tratam apenas do relacionamento entre o estabelecimento e a plataforma; a relação com o cliente final do restaurante segue as condições de cada estabelecimento.`,
      },
      {
        title: "3. Cadastro, equipe e segurança",
        text: "O estabelecimento deve informar dados verídicos e manter os acessos de sua equipe protegidos. Cada usuário recebe apenas as permissões da sua função (dono, gerente, cozinha ou caixa), e o responsável pelo cadastro responde pela guarda das credenciais e pela gestão de permissões da sua equipe.",
        items: [
          "Dados de cadastro (razão social, nome, e-mail e telefone) devem ser verdadeiros e atualizados.",
          "Cada membro da equipe usa login próprio e individual - credenciais não devem ser compartilhadas.",
          "O dono da conta é responsável por revogar acessos imediatamente quando alguém deixar a equipe.",
          "Em suspeita de acesso indevido, altere a senha e contate o suporte pelo e-mail de contato da plataforma.",
        ],
      },
      {
        title: "4. Planos, teste gratuito, cobrança e suspensão",
        text: "O plano escolhido no cadastro inclui período de teste gratuito de 7 dias, sem exigência de cartão. Após o teste, a assinatura é cobrada mensalmente via Mercado Pago, com renovação automática, sem armazenamento de dados de cartão pela plataforma. Os valores vigentes são os apresentados na página de planos no momento da contratação. Em caso de inadimplência ou cancelamento, o painel entra em modo de consulta/bloqueio até a regularização. Os limites técnicos de uso justo (como 8 pedidos por minuto por mesa) visam proteger a estabilidade do serviço para todos os clientes.",
        items: [
          "Teste grátis de 7 dias, sem cartão de crédito e sem compromisso de permanência.",
          "Cobrança mensal recorrente no Mercado Pago; o cancelamento interrompe as cobranças futuras.",
          "Conta em inadimplência segue legível em modo consulta até a regularização do pagamento.",
          "Limites de uso justo acompanham o plano contratado e são informados no painel.",
        ],
      },
      {
        title: "5. Cancelamento e reembolso",
        text: "O cancelamento pode ser solicitado a qualquer momento, encerrando as cobranças futuras e mantendo o acesso até o fim do período já pago. Para contratações realizadas à distância, aplica-se o direito de arrependimento em até 7 dias corridos (art. 49 do CDC). Os prazos, o passo a passo e as condições completos estão na Política de Cancelamento e Reembolso, disponível em /reembolso.",
      },
      {
        title: "6. Uso aceitável e limites técnicos",
        text: "A plataforma pode ser utilizada apenas dentro do seu propósito comercial normal. Para proteger a estabilidade e a segurança do serviço para todos os clientes, aplicamos limites técnicos de uso e regras de conduta mínimas.",
        items: [
          "Utilizar a plataforma apenas para atividades lícitas de restaurante, bar, café, lanchonete ou afins.",
          "Não compartilhar credenciais fora da equipe autorizada nem contornar cotas, limites ou bloqueios de plano.",
          "Não realizar testes de segurança, varreduras ou ataques à plataforma sem autorização prévia e por escrito.",
          "Não revender, alugar ou sublicenciar o acesso à plataforma a terceiros.",
          "Manter sob sua responsabilidade os equipamentos e a conexão necessários (impressoras, tablets e internet).",
        ],
      },
      {
        title: "7. Conduta proibida",
        text: "Como condição de uso, o estabelecimento se compromete a não utilizar a plataforma para fins ilícitos ou prejudiciais a terceiros.",
        items: [
          "Publicar conteúdo ilícito, fraudulento, difamatório ou que viole direitos de terceiros.",
          "Clonar, falsificar ou fraudar pagamentos, comandas ou comunicações enviadas pela plataforma.",
          "Enviar spam, praticar engenharia reversa, explorar falhas ou interferir no funcionamento do serviço.",
          "Usar o cardápio ou o delivery para aplicar golpes contra clientes finais ou contra a plataforma.",
        ],
      },
      {
        title: "8. Conteúdo do estabelecimento e propriedade intelectual",
        text: "Textos, fotos, vídeos, marcas, preços e descrições do cardápio são de responsabilidade exclusiva do restaurante, que declara possuir os respectivos direitos autorais e autorizações de uso. Em contrapartida, a plataforma, seu software, interface, marca e documentação permanecem propriedade do operador e de seus licenciantes. Enquanto a assinatura estiver ativa, concedemos uma licença limitada, não exclusiva e revogável para utilizar a plataforma na gestão do próprio estabelecimento.",
      },
      {
        title: "9. Disponibilidade e limitações",
        text: "A plataforma emprega esforços contínuos de disponibilidade e segurança, dependendo de provedores essenciais (hospedagem, banco de dados e gateway de pagamento). A plataforma não se responsabiliza por falhas decorrentes de infraestrutura de terceiros, erro de cadastro de preços pelo estabelecimento ou preparo/entrega dos pedidos.",
      },
      {
        title: "10. Modificações dos termos",
        text: "Estes Termos podem ser atualizados para refletir mudanças legais, técnicas ou de produto. Alterações relevantes serão comunicadas por e-mail ou aviso no painel com antecedência razoável. O uso continuado da plataforma após a vigência da nova versão significa aceitação das condições atualizadas; se discordar, basta cancelar a assinatura.",
      },
      {
        title: "11. Responsabilidade e foro",
        text: "Na máxima extensão permitida pela legislação aplicável, a plataforma responde apenas pelos danos diretos comprovadamente causados por falha própria na prestação do serviço, respondendo o estabelecimento pela operação, pelos preços cadastrados e pela relação com seus clientes. Fica eleito o foro da comarca onde se situa a sede do operador (identificada no item 2) para dirimir controvérsias decorrentes destes Termos, sem prejuízo do foro do domicílio do consumidor final quando a lei assim exigir.",
      },
    ],
  },
  "/privacidade": {
    title: "Política de Privacidade",
    subtitle: "Como os dados são tratados em conformidade com a Lei nº 13.709/2018 (LGPD).",
    updated: "dezembro de 2026",
    sections: [
      {
        title: "1. Controlador e Encarregado (DPO)",
        text: `Para os dados dos clientes finais (pedidos na mesa e delivery), o controlador é o próprio restaurante que realiza o atendimento, atuando o QR Mesa Cardápio como operador. Para os dados de cadastro, equipe e faturamento dos restaurantes usuários do painel, o controlador é ${hasCompanyInfo ? `${COMPANY_INFO.name} (CNPJ ${COMPANY_INFO.cnpj}, ${COMPANY_INFO.address})` : "o operador da plataforma QR Mesa Cardápio"}.${COMPANY_INFO.dpoEmail || COMPANY_INFO.contactEmail ? ` Canal do Encarregado (DPO) e privacidade: ${COMPANY_INFO.dpoEmail || COMPANY_INFO.contactEmail}.` : " Canal do Encarregado (DPO): pendente de configuração no ambiente."}`,
      },
      {
        title: "2. Dados tratados",
        text: "Os dados variam conforme o contexto em que são coletados. Em todos eles, só tratamos o que é necessário para operar o atendimento, o painel e a cobrança.",
        items: [
          "Mesa (QR Code): nome e, quando informado, telefone para identificar o pedido na comanda; verificação opcional de geolocalização sem armazenar coordenadas precisas (apenas o resultado da verificação é guardado).",
          "Delivery: nome, telefone, endereço de entrega, CEP e e-mail (opcional fora do pagamento online).",
          "Painel administrativo: nome, e-mail, função (dono, gerente, cozinha ou caixa) e registros de autenticação da equipe.",
          "Métricas anônimas do cardápio: identificador aleatório local do navegador para evitar contagem duplicada em janela de 30 minutos (curtidas, visualizações e tempo de tela por prato).",
          "Registros técnicos: eventos de erro (Sentry, quando habilitado) e logs de segurança, usados apenas para manter o serviço estável e protegido.",
        ],
      },
      {
        title: "3. Finalidades e bases legais",
        text: "Cada tratamento tem uma finalidade específica e uma base legal que a autoriza, nos termos dos arts. 7º e 11 da LGPD.",
        items: [
          "Execução de contrato: operar o atendimento, a comanda, o preparo, a entrega, os pagamentos e o suporte.",
          "Cumprimento de obrigação legal e fiscal: notas, registros financeiros e prazos exigidos pela legislação.",
          "Legítimo interesse: prevenção a fraudes, segurança do serviço e métricas agregadas de uso do cardápio.",
          "Consentimento: apenas para o que for opcional (como geolocalização na mesa), que pode ser recusado sem prejuízo do pedido.",
        ],
      },
      {
        title: "4. Compartilhamento e operadores",
        text: "Não vendemos dados de clientes finais nem os utilizamos para publicidade de terceiros. Compartilhamos apenas o estritamente necessário com operadores que ajudam a prestar o serviço, sempre mediante contrato de proteção de dados.",
        items: [
          "Supabase: banco de dados, autenticação e armazenamento de arquivos (hospedagem da aplicação).",
          "Mercado Pago: processamento de assinaturas e pagamentos online do delivery.",
          "ViaCEP: consulta de endereço por CEP informada pelo usuário no delivery.",
          "Sentry (quando habilitado): apenas eventos técnicos de falha, sem gravação de replay de sessão.",
        ],
      },
      {
        title: "5. Transferência internacional",
        text: "Alguns operadores podem armazenar ou processar dados fora do Brasil. Nesses casos, a transferência segue as regras da LGPD (art. 33), com contratos que garantem proteção adequada aos dados e medidas de segurança equivalentes às descritas nesta política.",
      },
      {
        title: "6. Segurança da informação",
        text: "Adotamos medidas técnicas e organizacionais compatíveis com o risco para proteger os dados contra acesso não autorizado, perda e alteração.",
        items: [
          "Transporte criptografado em todo o site e API (HTTPS).",
          "Isolamento multi-tenant por estabelecimento no banco de dados (RLS) - cada restaurante enxerga apenas os próprios dados.",
          "Controle de acesso por função (dono, gerente, cozinha e caixa) e sessões que expiram após inatividade.",
          "Acesso administrativo limitado a quem precisa, com registro de autenticação da equipe.",
        ],
      },
      {
        title: "7. Retenção e eliminação",
        text: "Guardamos cada categoria de dado apenas pelo tempo necessário para a finalidade que motivou a coleta ou pelo prazo exigido em lei.",
        items: [
          "Conta do restaurante: na exclusão, dados cadastrais e operacionais são removidos ou anonimizados.",
          "Registros financeiros: mantidos anonimizados pelo prazo legal/fiscal aplicável (padrão de 5 anos / 1.825 dias, com expurgo automático ao término).",
          "Pedidos da mesa: vinculados à comanda e encerrados conforme a operação do restaurante.",
          "Logs de segurança: retidos por período curto, apenas para investigação de incidentes.",
        ],
      },
      {
        title: "8. Direitos do titular (LGPD)",
        text: `Nos termos do art. 18 da LGPD, o titular pode solicitar confirmação, acesso, correção, portabilidade, anonimização ou eliminação de dados. Para pedidos feitos em um restaurante, a solicitação deve ser direcionada ao próprio restaurante (controlador). Para dados da conta do painel, o dono pode excluir a conta diretamente em Configurações ou contatar ${COMPANY_INFO.dpoEmail || COMPANY_INFO.contactEmail || "o suporte da plataforma"}.`,
      },
      {
        title: "9. Cookies e armazenamento local",
        text: "Utilizamos armazenamento local (localStorage) e cookies estritamente necessários para manter a sessão autenticada, o carrinho de delivery, curtidas locais e preferências da interface. Durante o checkout, o SDK do Mercado Pago pode utilizar armazenamento técnico antifraude. Não utilizamos cookies de publicidade nem rastreadores de marketing.",
      },
    ],
  },
  "/reembolso": {
    title: "Política de Cancelamento e Reembolso",
    subtitle: "Regras transparentes para assinaturas da plataforma e pedidos de delivery.",
    updated: "dezembro de 2026",
    sections: [
      {
        title: "1. Cancelamento da assinatura (Restaurantes)",
        text: "O restaurante pode cancelar sua assinatura recorrente a qualquer momento, sem multa contratual. O cancelamento interrompe as cobranças futuras no Mercado Pago e preserva o acesso aos recursos pagos até o encerramento do ciclo mensal já quitado.",
        items: [
          "Como cancelar: em Configurações → Assinatura, ou pelo canal de atendimento oficial.",
          "Efeito imediato: nenhuma cobrança nova é gerada a partir do cancelamento.",
          "Acesso: o painel segue funcionando até o fim do período já pago.",
          "Sem multa e sem fidelidade - o teste grátis também pode ser encerrado sem custo.",
        ],
      },
      {
        title: "2. Direito de arrependimento (7 dias - CDC art. 49)",
        text: "Para contratações realizadas à distância, caso a primeira cobrança já tenha ocorrido, o titular pode solicitar o cancelamento com reembolso integral em até 7 (sete) dias corridos contados da contratação inicial, pelo canal oficial de atendimento.",
        items: [
          "Prazo: 7 dias corridos a partir da contratação (primeira cobrança).",
          "Alcance: reembolso integral da primeira cobrança, sem descontos.",
          "Canal: e-mail de contato da plataforma, informando o e-mail da conta e o motivo.",
        ],
      },
      {
        title: "3. Prazo e forma de estorno",
        text: `Solicitações aprovadas são processadas junto ao Mercado Pago em até 5 dias úteis. O crédito depende da forma de pagamento usada, conforme os prazos abaixo.${COMPANY_INFO.contactEmail ? ` Solicitações devem ser enviadas para ${COMPANY_INFO.contactEmail} informando o e-mail da conta.` : ""}`,
        items: [
          "Cartão de crédito: estorno aparece na fatura conforme o prazo da administradora (geralmente 1 a 2 faturas).",
          "Pix: o valor é devolvido para a conta de origem do pagamento.",
          "Prazo interno: processamento em até 5 dias úteis após a aprovação da solicitação.",
          "Confirmação: você recebe um aviso quando o estorno é enviado ao meio de pagamento.",
        ],
      },
      {
        title: "4. Pedidos de Delivery (Consumidor final)",
        text: "Os pedidos realizados nos cardápios de delivery são vendidos diretamente pelo respectivo restaurante. Em caso de cancelamento, erro no pedido ou solicitação de estorno de pagamento online, o consumidor deve contatar diretamente o restaurante responsável pelo estabelecimento onde efetuou a compra.",
      },
      {
        title: "5. Como solicitar (passo a passo)",
        text: "O processo é simples e o mesmo para assinaturas e pagamentos online do delivery.",
        items: [
          "1. Envie a solicitação pelo canal oficial, com o e-mail da conta e o motivo do pedido.",
          "2. Você recebe a confirmação do recebimento em até 2 dias úteis.",
          "3. Analisamos o caso e, se aprovado, processamos o estorno no prazo do item 3.",
          "4. O reembolso é creditado no meio de pagamento original e a confirmação é enviada por e-mail.",
        ],
      },
    ],
  },
};

export default function Legal({
  path,
  go,
}: {
  path: "/termos" | "/privacidade" | "/reembolso";
  go: (path: string) => void;
}) {
  const content = legal[path];
  return (
    <div className="mx-auto max-w-4xl px-5 py-16 md:px-8">
      <span className="eyebrow">INFORMAÇÕES IMPORTANTES</span>
      <h1 className="mt-3 font-['Manrope'] text-[38px] font-extrabold tracking-[-0.06em] text-[#20402e] sm:text-[50px]">
        {content.title}
      </h1>
      <p className="mt-3 text-[14px] leading-7 text-[#55715a]">{content.subtitle}</p>
      <p className="mt-1 text-[11px] font-semibold text-[#55715a]">
        Última atualização: {content.updated}
      </p>
      {!hasCompanyInfo && (
        <div
          role="note"
          className="mt-8 rounded-xl border border-[#e6d5b8] bg-[#fff8eb] p-4 text-[12px] leading-6 text-[#6f4e14]"
        >
          Configuração pendente: preencha Razão Social, CNPJ, endereço e e-mail de contato/DPO
          (`VITE_COMPANY_*`) e realize a revisão jurídica final antes do lançamento comercial.
        </div>
      )}
      <div className="mt-10 space-y-5">
        {content.sections.map((section) => (
          <section key={section.title} className="rounded-2xl border border-[#e7ece4] bg-white p-6">
            <h2 className="text-[16px] font-bold text-[#2b4532]">{section.title}</h2>
            <p className="mt-3 text-[13px] leading-7 text-[#55715a]">{section.text}</p>
            {section.items && (
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[13px] leading-6 text-[#55715a]">
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      <button onClick={() => go("/")} className="btn-secondary mt-8">
        Voltar ao início <ArrowRight size={15} />
      </button>
    </div>
  );
}
