export const LEGAL_TERMS_CONTENT = `
<h2>1. Aceitação dos Termos</h2>
<p>Ao acessar e usar o QR Mesa Cardápio, você concorda com estes Termos de Uso e com nossa Política de Privacidade. Se não concordar, não utilize o serviço.</p>

<h2>2. Descrição do Serviço</h2>
<p>O QR Mesa Cardápio é uma plataforma SaaS que permite a restaurantes criar cardápios digitais acessíveis via QR Code, receber pedidos diretamente da mesa, gerenciar comanda, caixa, cozinha e equipe em tempo real.</p>

<h2>3. Conta e Responsabilidades</h2>
<p>Você é responsável por manter a confidencialidade de sua senha e por todas as atividades que ocorrerem em sua conta. O QR Mesa Cardápio não se responsabiliza por perdas ou danos decorrentes do não cumprimento desta obrigação.</p>

<h2>4. Compartilhamento e Operadores</h2>
<p>Compartilhamos dados apenas com os operadores necessários à operação: o Supabase (hospedagem de dados e autenticação) e o Mercado Pago (processamento de pagamentos da assinatura), cada um sob suas próprias políticas de privacidade. Quando o gestor habilita a monitoragem de erros, o Sentry recebe registros técnicos de falhas da interface (erro, página e versão), sem conteúdo de pedidos nem dados de clientes finais; sem essa configuração, nenhum dado sai para o Sentry. Não vendemos nem cedemos dados a terceiros para fins de marketing.</p>

<h2>5. Segurança e Retenção</h2>
<p>Adotamos medidas técnicas e organizacionais razoáveis para proteger seus dados. Dados de pedidos e comanda são retidos enquanto a conta estiver ativa e por até 5 anos após o encerramento para fins fiscais e legais.</p>

<h2>6. Cancelamento e Reembolso</h2>
<p>Você pode cancelar sua assinatura a qualquer momento. O acesso permanece ativo até o fim do período pago. Não há reembolso proporcional por períodos parciais não utilizados.</p>

<h2>7. Alterações nos Termos</h2>
<p>Podemos atualizar estes Termos periodicamente. A versão atualizada será publicada nesta página com a data de revisão. O uso contínuo do serviço após alterações constitui aceitação dos novos termos.</p>

<h2>8. Lei Aplicável e Foro</h2>
<p>Estes Termos são regidos pelas leis da República Federativa do Brasil. Fica eleito o foro da comarca de São Paulo/SP para dirimir quaisquer controvérsias, com renúncia a qualquer outro, por mais privilegiado que seja.</p>
`;

export const LEGAL_PRIVACY_CONTENT = `
<h2>1. Controlador de Dados</h2>
<p>QR Mesa Cardápio é o controlador dos dados pessoais que você nos fornece ao usar a plataforma.</p>

<h2>2. Dados Coletados</h2>
<ul>
<li><strong>Dados de conta:</strong> nome, e-mail, senha (hash), telefone opcional.</li>
<li><strong>Dados do restaurante:</strong> nome, slug, cidade, endereço, telefone, horário, descrição, logo, banner, tema.</li>
<li><strong>Dados operacionais:</strong> pedidos, itens, comanda, pagamentos, equipe, configurações.</li>
<li><strong>Dados de uso:</strong> logs de acesso, erros da interface (se monitoramento habilitado), preferências.</li>
</ul>

<h2>3. Finalidades</h2>
<ul>
<li>Prestação do serviço (cardápio, pedidos, comanda, caixa, gestão).</li>
<li>Autenticação e segurança (login, MFA, recuperação de senha).</li>
<li>Cobrança de assinatura via Mercado Pago.</li>
<li>Comunicação transacional (confirmações, alertas).</li>
<li>Melhoria do produto (erros anonimizados, se Sentry habilitado).</li>
</ul>

<h2>4. Compartilhamento</h2>
<ul>
<li><strong>Supabase:</strong> hospedagem do banco de dados e autenticação (processador de dados).</li>
<li><strong>Mercado Pago:</strong> processamento de pagamentos da assinatura (processador de dados).</li>
<li><strong>Sentry (opcional):</strong> monitoramento de erros da interface, sem dados de clientes finais nem pedidos.</li>
</ul>
<p>Não vendemos nem cedemos dados a terceiros para fins de marketing.</p>

<h2>5. Retenção</h2>
<ul>
<li>Dados de conta e restaurante: enquanto a conta estiver ativa + 5 anos após encerramento.</li>
<li>Dados de pedidos e financeiros: 5 anos (obrigação fiscal).</li>
<li>Logs de erro (Sentry): 90 dias.</li>
</ul>

<h2>6. Seus Direitos (LGPD)</h2>
<p>Você pode solicitar: confirmação de tratamento, acesso, correção, anonimização, bloqueio, eliminação, portabilidade, informação sobre compartilhamento, revogação de consentimento. Para exercer seus direitos, entre em contato pelo e-mail de suporte.</p>

<h2>7. Segurança</h2>
<p>Criptografia em trânsito (TLS 1.2+), em repouso (AES-256 no Supabase), autenticação com MFA opcional, políticas de senha forte, rate limiting em APIs sensíveis.</p>

<h2>8. Transferência Internacional</h2>
<p>Os dados são hospedados em servidores no Brasil (região São Paulo do Supabase). Em caso de transferência, garantimos cláusulas contratuais padrão ou decisão de adequação.</p>

<h2>9. Alterações</h2>
<p>Esta Política pode ser atualizada. A versão vigente estará sempre disponível nesta página.</p>

<h2>10. Contato</h2>
<p>Dúvidas sobre privacidade: suporte@qrmesacardapio.com.br</p>
`;