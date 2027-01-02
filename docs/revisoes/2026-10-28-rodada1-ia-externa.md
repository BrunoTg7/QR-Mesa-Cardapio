# Revisão externa - rodada 1 (IA externa, 2026-10-28)

> **Proveniência:** resposta de IA revisora externa (ChatGPT/Claude/Gemini),
> baseada **apenas** no `RELATORIO_REVISAO_EXTERNA.md` (§1–8) atualizado em
> 2026-10-26 - sem acesso ao código. Itens marcados "não verifiquei" foram
> triados contra o código real em `docs/revisoes/2026-10-28-triagem-rodada1.md`
> quando essa triagem existir.

---

## Top 10 achados (por prioridade)

**1. P0 - Webhooks com `--no-verify-jwt` sem validação de assinatura confirmada.** O doc diz que a autorização é "chave de API conferida na função". Para o Mercado Pago, o correto é validar o header `x-signature` (HMAC com o segredo do webhook) e **sempre reconsultar o recurso na API do MP** antes de alterar estado. Sem isso, qualquer pessoa que descubra a URL pode forjar "pagamento aprovado" ou "assinatura autorizada". *Não verifiquei* se isso já existe.

**2. P0 - RLS é a única cerca e não há teste automatizado de policies.** Um vazamento entre restaurantes é o pior incidente possível para um SaaS multi-tenant. Antes do 1º cliente: suíte (pgTAP ou script SQL) que, para cada tabela, roda como `anon`, dono A, dono B, cozinha e caixa, e prova leitura/escrita cruzada negada.

**3. P0 - Pix estático no front + conciliação manual.** O valor e a chave vêm de dados que o cliente (dispositivo) manipula; não há confirmação de pagamento. Aceitável como "ajuda de cobrança" para o caixa, mas **não pode** ser tratado como prova de pagamento. Defina o texto da UI como "QR para pagar" e o caixa confirma manualmente; migre para Pix dinâmico (MP) como padrão quando validado. Também: a chave Pix do restaurante é editável por quem? Se um gerente comprometido troca a chave, o dinheiro desvia. Exigir dono + log de auditoria na alteração.

**4. P0 - Checkout transparente nunca rodou contra TEST do MP e envolve dinheiro.** Há 3 caminhos de ativação (RPC, webhook, `plans-verify`) e loop com retry/fallback. Risco real de cobrança duplicada ou assinatura órfã. Teste end-to-end em sandbox com cartões de teste (aprovado, recusado, pendente, timeout) antes de ligar em produção.

**5. P1 - Idempotência da ativação: `mp_preapproval_id` só basta se for `UNIQUE` e a ativação for um upsert atômico.** Também trate: webhook chegando antes de a linha existir (guardar o evento bruto e reprocessar), eventos fora de ordem (comparar timestamp/status, nunca regredir `authorized`→`pending`), e cancelamento depois de ativação. Recomendo tabela `webhook_events` com `UNIQUE(provider, event_id)` e processamento transacional. *Não verifiquei* o schema.

**6. P1 - Fail-open no gate de assinatura é rombo de receita e ainda escondido num estado "ambíguo".** A intenção (não travar cliente legítimo) é boa, mas "coluna ausente" é erro de deploy, não estado de negócio. Sugestão: fail-open **somente por janela curta** (ex.: grace de 3–5 dias após `past_due`/ambíguo) e alerta ao Sentry/log sempre que o ramo ambíguo disparar. Assim você vê o problema em vez de dar acesso eterno sem perceber.

**7. P1 - Antifraude do pedido é fraco contra o ataque mais provável.** PIN de 4 dígitos = 10 mil combinações: sem rate limit por IP/mesa/dispositivo, é força-bruta trivial. GPS é spoofável (e falha em ambiente fechado/prédio). Mitigações baratas: rate limit na RPC `create_order` (por mesa e IP), PIN rotativo/curto-prazo ou token embutido no QR por mesa (impresso), limite de pedidos pendentes por mesa, e botão de "cancelar/estornar" para a cozinha. O risco principal é **trote** (pedido falso consumindo cozinha), não fraude financeira.

**8. P1 - Trial de 7 dias sem cartão: abuso e custo.** Barato de reduzir: exigir e-mail verificado, 1 trial por CNPJ/telefone/e-mail normalizado (sem `+alias`), e limitar capacidades no trial (ex.: sem Pix dinâmico, marca d'água "feito com…" no cardápio). Alternativa: trial de 14 dias **com** cartão (menor volume, conversão maior por lead). Teste A/B depois, mas comece com verificação de telefone/WhatsApp, que também melhora o onboarding.

**9. P2 - Operação e confiabilidade (pg_cron, backups, observabilidade).** Mesa que fecha por cron é best-effort; adicione verificação de saúde (query que alerta se existe mesa aberta >N horas) e monitoramento do job. Sem equipe, defina: backups/PITR do Supabase ativados, alertas de erro nas edge functions, página de status simples e um runbook de 1 página ("webhook parou", "banco fora"). Também: limites de plano Supabase (conexões Realtime) para restaurantes simultâneos.

**10. P2 - Falta de teste E2E do fluxo central e de aceite de pagamento real.** Um Playwright cobrindo cadastro → pedido pelo QR → KDS → caixa → fechar conta, rodando no CI contra um Supabase local/branch. É o fluxo que paga as contas; validar manual a cada mudança não escala para uma pessoa só.

## Tabela completa

| Prio | Área | Trecho citado | Achado | Por quê | Sugestão |
|---|---|---|---|---|---|
| P0 | Segurança | "`--no-verify-jwt`… chave de API conferida na função" | Sem menção a validação de `x-signature` do MP | Webhook forjável altera status de pagamento/assinatura | Validar HMAC + reconsultar recurso na API do MP; rejeitar o resto. Não verifiquei |
| P0 | Segurança | "RLS é a única cerca" (§6.5) | Sem testes de policy | Vazamento cruzado entre tenants | pgTAP/SQL por papel e tabela no CI |
| P0 | Pagamentos | "Pix estático gerado localmente" | Sem confirmação de pagamento; chave editável | Fraude/desvio, falsa sensação de "pago" | Caixa confirma; auditoria + restrição de edição da chave; Pix dinâmico depois |
| P0 | Pagamentos | "ainda não testado contra TEST do MP" | Fluxo financeiro sem sandbox | Cobrança duplicada/órfã | E2E em TEST com cenários de falha antes de produção |
| P1 | Pagamentos | "`mp_preapproval_id` basta?" (§7.10) | Depende de UNIQUE + atomicidade | Três caminhos concorrentes | UNIQUE, upsert atômico, tabela `webhook_events`, ordenação por estado |
| P1 | Pagamentos | "RPC falhou → 200 `activated:false`… verify até 1x" | Se o verify falhar, usuário pagou e não ativou | Cliente irritado, suporte manual | Reconciliação periódica (cron) de `pending` + e-mail "estamos confirmando" |
| P1 | Negócio/Segurança | "Fail-open no gate" | Ambíguo ≠ estado de negócio; sem alerta | Receita vaza e ninguém vê | Grace com prazo + log/alerta no ramo ambíguo |
| P1 | Antifraude | "PIN de 4 dígitos + GPS + limite" | PIN sem rate limit; GPS spoofável | Trote/força-bruta | Rate limit por mesa/IP, PIN rotativo ou token no QR, limite de pendentes |
| P1 | Negócio | "Trial 7 dias sem cartão" | Abuso por cadastro descartável | Custo + base inflada | Verificação de e-mail/telefone, 1 por CNPJ, limites no trial |
| P1 | Jurídico | "`/termos` e `/privacidade`… revisão jurídica pendente" | Processa dados de terceiros (clientes finais) e cobra | LGPD; contrato do SaaS | Revisão antes de cobrar; DPA simples; política de retenção/exclusão de conta |
| P2 | Dados | "Concorrência no fecho de conta" (§6.3) | Corrida não testada | Conta fechada duas vezes / pagamento duplicado | `SELECT … FOR UPDATE` ou constraint de estado + teste com 2 sessões |
| P2 | Dados | "RPC `security definer` no schema `private`" | Risco clássico: `search_path` não fixado e checagem de papel dentro da função | Escalada de privilégio | `SET search_path = ''` em toda função; checar `auth.uid()`/papel dentro. Não verifiquei |
| P2 | Segurança | "schema `private` fora da Data API" | Correto, mas `anon` ainda precisa de `EXECUTE` nas RPCs públicas; expor via wrapper em `public` | Confusão de grants | Revisar `GRANT EXECUTE` por função; revogar `PUBLIC` por padrão. Não verifiquei |
| P2 | Operação | "`pg_cron`… best-effort" | Sem monitoramento do job | Mesas abertas indefinidamente | Query de saúde + alerta |
| P2 | Operação | Projeto solo | Sem backup/runbook/status descritos | Incidente = perda de confiança | PITR, alertas, runbook de 1 página |
| P2 | Testes | "Só unitários" (§6.1) | Sem E2E nem teste de componente do gate | Regressão no fluxo que gera receita | Playwright do fluxo central; teste do gate com estados reais |
| P2 | SEO | "meta por rota em JS + sitemap fixo" | Para a landing funciona; riscos: SPA sem SSR, conteúdo só pós-JS, social previews (OG) não executam JS | WhatsApp/Instagram não rodam JS → preview sem título/imagem | Pré-renderizar a landing (ou HTML estático com meta/OG no `index.html` da rota); manter cardápios fora do índice |
| P2 | Produto | Fluxo §3 | Sem menção a: cliente pedir novamente/chamar garçom, pedido recusado/item esgotado, alteração/cancelamento, impressão da comanda | São as dores diárias de restaurante | Item esgotado em tempo real, "chamar garçom", cancelamento com motivo |
| P2 | Produto | "Cadastro cria restaurante + mesas padrão" | Onboarding: o dono precisa montar cardápio do zero | Principal ponto de abandono | Importar cardápio (foto/PDF/planilha), modelos por tipo de restaurante, checklist "pronto em 10 min", QR em PDF pronto para imprimir |
| P3 | Performance | "celular do cliente é o gargalo" | Sem orçamento de performance citado | Rede 4G ruim em restaurante | Budget (ex.: <150 kB JS no cardápio), imagens otimizadas/lazy, PWA/cache; medir com Lighthouse mobile |
| P3 | Negócio | "Básico R$ 49,90 (15 mesas) × Pro R$ 89,90" | Limite por mesas é uma métrica razoável, mas o salto é pequeno e o Pro "ilimitado" não tem diferenciais claros | Pouco incentivo de upgrade; ancoragem fraca | Diferenciar por valor: Pix dinâmico, relatórios, multiusuário/cargos, cupons; considerar plano anual com desconto |
| P3 | Negócio | Aquisição não citada | Sem canal de vendas descrito | Produto B2B local depende de venda ativa | Demo pronta (já existe), vídeo de 60 s, venda por WhatsApp, programa de indicação, parcerias com contadores/fornecedores |
| P3 | Produto | "WhatsApp adiado" | Dono pequeno vive no WhatsApp | Notificação de pedido/assinatura | Link `wa.me` de suporte e e-mails transacionais primeiro; Meta API depois |
| P3 | Dados | Sentry opcional | Em produção, sem Sentry você fica cego | Projeto solo | Ligar Sentry no front e logs/alertas nas functions desde o dia 1 |

## Respostas curtas às suas perguntas (§7)

- **1 (multi-tenant):** o desenho é o certo; o schema `private` fora da Data API é boa prática. O risco desloca-se para `security definer` mal escrita (search_path, falta de checagem de papel) e grants. Teste de policies resolve a maior parte. *Não verifiquei.*
- **2 (antifraude):** razoável para trote casual; fraco contra alguém determinado. Adicione rate limit.
- **3 (assinatura):** sólido se webhook for validado + reconciliação periódica + re-validação ao abrir o painel (você já tem `plans-verify`; chame-o também por cron para `pending`).
- **4 (Pix estático):** sim, é adulterável no dispositivo e não concilia. Use só como conveniência; Pix dinâmico para confirmação automática.
- **5 (fail-open):** aceitável só com prazo e alerta; sem isso, é rombo silencioso.
- **6 (trial):** verificação de telefone/e-mail + 1 por CNPJ + limites no trial.
- **7 (RPCs):** o custo é real (mais SQL para manter e testar), mas compensa pela segurança; mitigue gerando tipos (`supabase gen types`) e testes de função.
- **9–10:** cobrança duplicada é evitável se o token for tratado como descartável (você já fez) e se houver `UNIQUE` + checagem de assinatura ativa por restaurante antes de criar nova preapproval.
- **11 (SEO):** o Google executa JS, mas é mais lento e menos confiável; para uma landing de conversão, pré-renderize. O maior ganho está nas previews OG para WhatsApp.
- **12 (preço):** faixa plausível para restaurante pequeno; teste valor percebido (mais barato que garçom/impressão de cardápio) e ofereça plano anual.
- **13 (produto):** onboarding (importação de cardápio) e material de venda vêm antes de novas features.

## O que eu bloquearia antes do primeiro cliente pagante

1. **Validação de assinatura dos webhooks do MP** + reconsulta na API (P0).
2. **Suíte de teste de RLS** provando isolamento entre restaurantes e entre papéis (P0).
3. **Ciclo completo do checkout em sandbox do MP** (aprovado, recusado, pendente, reenvio de webhook fora de ordem) e `mp_preapproval_id` com `UNIQUE` (P0/P1).
4. **Pix estático reposicionado** como auxiliar (sem "pago" automático) e chave Pix protegida/auditada (P0).
5. **Rate limit na criação de pedido/PIN** (P1).
6. **Alerta no ramo fail-open** e prazo de grace (P1).
7. **Termos/Privacidade revisados** e backups + Sentry ligados em produção (P1/P2).

Todo o resto (E2E completo, pré-render, planos, onboarding avançado) pode vir logo depois do primeiro cliente, desde que você acompanhe esse primeiro cliente de perto.
