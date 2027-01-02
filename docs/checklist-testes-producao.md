# Checklist guiado - testes de produção

> **Objetivo:** validar o QR Mesa Cardápio de ponta a ponta em produção, marcando o que já funciona e registrando o que falhar, antes de colocar um restaurante real para usar.
>
> **Como usar:** cada passo tem um ID (ex.: `B5.3`), quem faz e o resultado esperado. Marque `[x]` quando passar, `[!]` quando falhar (e registre na tabela de bugs no final). Para executar um bloco com a IA, diga: **"vamos no bloco 5"** ou **"B5.3 falhou: <o que aconteceu>"**.

**Legenda**

- `[ ]` a testar
- `[x]` verificado e funcionando
- `[!]` falhou / precisa de correção
- `[-]` bloqueado ou não se aplica no momento
- 🤖 IA (Playwright/terminal/consulta de bundle)
- 🧑 Você (Supabase, Vercel, celular, pagamento real)
- 🤝 ambos

**Ambiente**

- Produção: `https://qr-mesa-cardapio.vercel.app`
- Loja real de teste: slug `santa-terezinha` (6 mesas)
- Demo pública: `/casa-do-patio` e `/casa-do-patio/mesa/1`
- Supabase de produção: projeto `sojxypzxtowutyatjbqj`
- URL do QR real: `https://qr-mesa-cardapio.vercel.app/santa-terezinha/mesa/<n>?chave=<uuid-do-QR>`
  - A chave **não fica versionada neste arquivo**. Pegue a URL no painel (Gestão → QR) ou peça para eu extrair do botão de QR.

---

## 0. Radar de status (22/12/2026)

| Item | Status | Observação |
| --- | --- | --- |
| Pipeline local (format, typecheck, 320 testes, build) | ✅ verificado | Rodado após os ajustes de NPS/estoque/KDS/polling/debounce |
| Migração `36_estorno_estoque_nps.sql` aplicada no Supabase | ✅ informado por você | Falta confirmar `nps_submit` exposta em Settings → API → Functions |
| Front novo desta rodada em produção | ❌ ainda não | Alterações locais ainda não commitadas/pushadas |
| **⚠️ NPS em produção agora** | ⚠️ atenção | Com a 36 aplicada e o front antigo no ar, o insert direto em `nps_ratings` está bloqueado; o NPS volta a gravar quando o front novo for deployado |
| Edge Functions do Mercado Pago / planos | ❓ a validar | `pix-charge`, `payments-webhook`, `delivery-checkout`, `plans-*` |
| `pnpm test:db` (pgTAP/RLS) | ⏳ pendente | Docker local estava desligado; precisa rodar com Docker ligado ou no CI |
| Produtos de teste em produção | ⚠️ remover depois | "X-Burger Artesanal", "Coca-Cola 350ml", "Brownie na Chapa" |
| Alterações não relacionadas no working tree | ⚠️ não misturar | `.env.example`, `src/Customer.tsx`, `src/PublicSite.tsx`, `src/lib/monitoring.ts`, `src/lib/seo.ts`, `vercel.json`, `vite.config.ts` |

---

## Bloco 0 - Publicar o front atual (pré-requisito dos testes novos)

> Sem este bloco, os testes de `invalid_qr_key`, NPS via RPC, beep do KDS, polling de 12 s e debounce não podem ser validados em produção.

- [X] **B0.1** 🤖🧑 Revisar o diff e commitar **somente** a entrega desta rodada:
  - `src/lib/realdata.ts`, `src/App.tsx`, `src/lib/hooks.ts`, `src/lib/coalesce.ts`, `src/Operations.tsx`
  - `src/lib/realdata.test.ts`, `src/Operations.test.tsx`, `src/lib/coalesce.test.ts`
  - `supabase/36_estorno_estoque_nps.sql`
  - **Não incluir** `.env.example` nem as alterações não relacionadas listadas no radar.
- [X] **B0.2** 🤖🧑 Push para `main` e aguardar o deploy da Vercel.
- [] **B0.3** 🤖 Conferir se produção está servindo o bundle novo: comparar `assets/index-*.js` do `dist/index.html` local com o HTML de produção.
- [X] **B0.4** 🧑 Confirmar em Supabase → Settings → API → Functions se `nps_submit` está habilitada (schema `private` exposto).
- [X] **B0.5** 🤝 Abrir `https://qr-mesa-cardapio.vercel.app/santa-terezinha/mesa/1?chave=<uuid>` em produção e confirmar que o cardápio da mesa carrega (regressão do `?chave=`).
- [! - ela funciona do mesmo jeito entao nao dá erro e deveria quando tem chave errada mesmo q se acessar so ate a mesa/1 ela funciona do mesmo jeito com a chave errada ou correta] **B0.6** 🤝 Abrir a mesma URL com `?chave=00000000-0000-0000-0000-000000000000` e confirmar a mensagem amigável de QR inválido (não pode aparecer `invalid_qr_key` cru).

**Esperado no fim do bloco:** produção com o bundle novo, `?chave=` funcionando, erro de chave traduzido e `nps_submit` exposta.

---

## Bloco 1 - Infraestrutura e Supabase

- [X] **B1.1** 🧑 Rodar `supabase/diagnostico_producao.sql` no SQL Editor e anotar o resultado:
  - [X] Colunas `trial_ends_at` e `print_settings` em `restaurants` (2 linhas)
  - [X] Extensão `pg_cron` instalada e job `s9-mesa-ociosa` presente (1 linha)
  - [X] Bucket `assets` público (`public = true`)
  - [X] Super admin configurado (1 linha com o e-mail correto)
  - [X] RPCs principais do schema `private` listadas
  - [X] `mp_access_token`/`mp_webhook_secret` preenchidos (se for testar Pix dinâmico/MP; **não colar os segredos em lugar nenhum**)
- [X] **B1.2** 🧑 Conferir a migração 36 no banco:
  - [X] Coluna `orders.stock_restored_at` existe
  - [X] Trigger `trg_restore_stock_on_cancel` existe em `orders`
  - [X] RPC `private.nps_submit` existe e está exposta
  - [X] Policy `nps_insert` não existe mais em `nps_ratings`
- [X] **B1.3** 🧑 Conferir a publicação `supabase_realtime`: devem estar presentes, no mínimo, `orders`, `products`, `restaurant_tables`, `categories`, `bills`, `payment_transactions`, `subscription_payments` e `waiter_calls`.
  - [X] Se `delivery_orders` não estiver publicada, anotar: o KDS de delivery cai no fallback de polling de 12 s (não é bloqueador, mas é uma lacuna de tempo real).
- [X] **B1.4** 🧑 Conferir no Supabase → Edge Functions se estão deployadas/ativas: `pix-charge`, `payments-webhook`, `delivery-checkout`, `plans-checkout`, `plans-subscribe`, `plans-verify`, `plans-webhook`, `account-delete`, `admin-users`.
- [X] **B1.5** 🤖 Rodar `pnpm test:db` com Docker ligado (ou confirmar o job `db-tests` verde no CI).
- [X] **B1.6** 🧑 Confirmar que existe backup/recuperação do projeto Supabase e anotar a periodicidade.

---

## Bloco 2 - Site público, SEO e confiança

- [X] **B2.1** 🤝 `/` carrega em celular e desktop, com título/descrição corretos e CTAs funcionando.
- [X] **B2.2** 🤝 `/planos` mostra os preços atuais (Básico R$ 49,90 / Profissional R$ 89,90) e o CTA de assinatura.
- [X] **B2.3** 🤝 `/cadastro` cria uma conta nova de teste e leva ao painel/trial.
- [X] **B2.4** 🤝 `/login` entra com a conta de teste; logout funciona.
- [X] **B2.5** 🧑 `/termos`, `/privacidade` e `/reembolso` abrem e mostram os dados da empresa (requer as alterações pendentes no working tree deployadas + `VITE_COMPANY_*` preenchidos na Vercel).
- [ ] **B2.6** 🤖 `/robots.txt` e `/sitemap.xml` respondem 200 e listam as rotas esperadas.
- [X] **B2.7** 🤝 `/casa-do-patio` (cardápio demo) e `/casa-do-patio/mesa/1` abrem no celular sem erro.
- [ ] **B2.8** 🤖 Medir carregamento do site público em 4G simulado e anotar o tamanho do bundle inicial (hoje ~524 kB; candidato a code-splitting).

---

## Bloco 3 - Conta, trial e assinatura

- [X] **B3.1** 🧑 Criar conta nova e confirmar trial de 7 dias visível no painel.
- [X] **B3.2** 🤝 Login, logout e recuperação de senha.
- [X] **B3.3** 🧑 No plano Básico, tentar passar de 15 mesas ativas e confirmar o bloqueio/mensagem.
- [!- nao tem nem um sistema de garçom] **B3.4** 🧑 No plano Profissional, confirmar liberação de mesas ilimitadas e do pedido pelo garçom.
- [ ] **B3.5** 🧑 Assinatura por cartão no modal transparente (usar sandbox/cartão de teste ou valor controlado; não fazer cobrança real sem intenção).
- [ ] **B3.6** 🧑 Assinatura por Pix/boleto no checkout hospedado (`plans-checkout`).
- [ ] **B3.7** 🧑 Confirmar retorno do webhook/verify (`plans-webhook`/`plans-verify`) e mudança de status da assinatura.
- [ ] **B3.8** 🧑 Simular conta bloqueada/inadimplente e confirmar o `PlanBlockedBanner` e o modo consulta.
- [ ] **B3.9** 🧑 Se MFA estiver habilitado para a conta, validar TOTP em um login novo.

---

## Bloco 4 - Cardápio e gestão do restaurante

- [X] **B4.1** 🤝 Gestão → Produtos: criar/editar produto com nome, descrição, preço, preço comparativo, foto, disponibilidade, estoque e janela de horário.
- [X] **B4.2** 🤝 Foto enviada vira WebP e aparece no cardápio público.
- [ ] **B4.3** 🤝 Categorias: criar, renomear, reordenar e excluir sem quebrar produtos.
- [ ] **B4.4** 🤝 Adicionais por produto: criar adicional e vincular a um produto; conferir no cardápio do cliente.
- [ ] **B4.5** 🤝 Cross-sell: configurar sugestão e conferir no carrinho do cliente.
- [ ] **B4.6** 🤝 QR Studio: baixar PDF gráfica, PNG 300 DPI, SVG e ZIP com todas as mesas.
- [ ] **B4.7** 🤝 Mesas: criar mesa, gerar QR, liberar mesa e gerar novo PIN.
- [ ] **B4.8** 🤝 Equipe: convidar membro, alterar papel (dono/gerente/cozinha/caixa) e remover membro.
- [ ] **B4.9** 🧑 Segurança: testar régua anti-fraude (GPS ligado/desligado e alerta de valor alto) e confirmar o card amarelo no KDS.
- [ ] **B4.10** 🧑 Pagamentos: salvar Pix estático e conferir se aparece no cliente/caixa; se usar Mercado Pago, salvar credenciais e confirmar que a UI não mostra erro.
- [ ] **B4.11** 🧑 TV de pedidos: ativar TV, copiar link, rotacionar token (link antigo deve parar) e desativar.
- [ ] **B4.12** 🧑 Delivery: configurar zonas, taxas, pedido mínimo e ativar/desativar.
- [ ] **B4.13** 🤝 Avaliações: painel de NPS mostra média/distribuição/comentários após um envio de teste.

---

## Bloco 5 - Fluxo do cliente na mesa (coração do produto)

> Use dois celulares (ou uma janela anônima) e a mesa 1 de `santa-terezinha`.

- [ ] **B5.1** 🤝 Abrir o QR real com `?chave=` no celular 1: o cardápio da mesa aparece com categorias, produtos, preços, fotos e adicionais.
- [ ] **B5.2** 🤝 Abrir a comanda no celular 1 (primeiro aparelho) e confirmar que o PIN é exibido/compartilhado.
- [ ] **B5.3** 🤝 No celular 2, abrir a mesma mesa: deve pedir PIN. Testar PIN errado (deve recusar) e PIN correto (deve entrar).
- [ ] **B5.4** 🤝 Abrir a URL com chave errada/ausente e confirmar a mensagem amigável de QR inválido (após o Bloco 0).
- [ ] **B5.5** 🤝 Montar carrinho com 2 itens: um com adicional e observação, outro com ponto da carne (se aplicável).
- [ ] **B5.6** 🤝 Enviar o pedido e confirmar a tela de sucesso.
- [ ] **B5.7** 🤝 Acompanhar o status no celular: deve atualizar por polling (10 s) sem recarregar a página.
- [ ] **B5.8** 🤝 Chamar garçom e confirmar que a chamada aparece no banner do painel.
- [ ] **B5.9** 🤝 Pedir a conta e confirmar que o pedido de conta aparece no painel/caixa.
- [ ] **B5.10** 🤝 Após o fechamento da conta, enviar uma nota NPS (1–5 + comentário) e confirmar a gravação em `nps_ratings` (via RPC `nps_submit`, após o Bloco 0).
- [ ] **B5.11** 🧑 Opcional: validar sessão ociosa (pg_cron/job `s9-mesa-ociosa`) e o encerramento pelo aparelho.

---

## Bloco 6 - KDS, TV e garçom

- [ ] **B6.1** 🤝 Pedido novo aparece no KDS em tempo real (sem recarregar) com mesa, itens, adicionais e observação.
- [ ] **B6.2** 🤝 Clicar em **Ativar som** no KDS e enviar outro pedido: deve tocar o beep e o botão virar **Som ligado**.
- [ ] **B6.3** 🤝 Clicar em **Som ligado** para silenciar e enviar outro pedido: não deve tocar.
- [ ] **B6.4** 🤝 Pedido sinalizado pela régua anti-fraude: card amarelo + botão **Confirmar pedido**; “Iniciar preparo” fica travado até confirmar.
- [ ] **B6.5** 🤝 Avançar status: `received` → `preparing` → `ready`; conferir reflexo no cliente e na TV.
- [ ] **B6.6** 🧑 Impressão pelo diálogo do navegador (Chrome/Edge/Safari): comanda sai formatada em 58 mm ou 80 mm.
- [ ] **B6.7** 🧑 Impressão direta ESC/POS via WebUSB/Web Serial no Chrome/Edge desktop (se houver impressora compatível): conectar e imprimir.
- [ ] **B6.8** 🤝 Botão **Imprimir** no card do KDS reimprime a comanda.
- [ ] **B6.9** 🤝 Fallback de Realtime: com o KDS aberto, bloquear o WebSocket do Supabase (DevTools → Network → offline/block `wss://*.supabase.co`) e criar um pedido; ao voltar a rede/visibilidade, o pedido deve aparecer em até ~12 s.
- [ ] **B6.10** 🤝 TV de pedidos `/tv/<token>`: ativar no painel, abrir em outra tela, confirmar colunas “Em preparo/Pronto”, beep e atualização; token inválido mostra tela de aviso.
- [ ] **B6.11** 🤝 Garçom: logar com papel `garcom`, ver banner de chamadas, atender chamada (some do banner) e testar pedido pelo garçom (deve funcionar só no plano Profissional).
- [ ] **B6.12** ⚠️ **Cancelamento de pedido:** hoje **não existe botão** de cancelar pedido de mesa no KDS/Caixa. O gatilho de estorno de estoque (`36`) existe no banco, mas precisa de uma ação de UI/RPC para ser disparado. Anotar como melhoria pendente, não como teste que passa.

---

## Bloco 7 - Caixa, fechamento e financeiro

- [ ] **B7.1** 🤝 Abrir o caixa do dia e confirmar que a sessão fica aberta.
- [ ] **B7.2** 🤝 Lançar sangria e suprimento e conferir o saldo.
- [ ] **B7.3** 🤝 Fechar mesa no modo **total** (`full`).
- [ ] **B7.4** 🤝 Fechar mesa no modo **por pessoa** (`person`).
- [ ] **B7.5** 🤝 Fechar mesa no modo **dividir igualmente** (`split`).
- [ ] **B7.6** 🤝 Fechar mesa no modo **valor fixo/parcial** (`fixed`).
- [ ] **B7.7** 🤝 Aplicar taxa de serviço, desconto e gorjeta (com usuário dono/gerente) e conferir os totais.
- [ ] **B7.8** 🤝 Receber em dinheiro (com troco) e cartão/maquininha manual.
- [ ] **B7.9** 🤝 Pix estático: gerar QR, conferir o comprovante, marcar a trava de conferência e dar baixa.
- [ ] **B7.10** 🧑 Pix dinâmico Mercado Pago: gerar cobrança (`pix-charge`), pagar um valor pequeno de teste e confirmar o webhook (`payments-webhook`) aprovando e liberando a mesa.
- [ ] **B7.11** 🤝 Fechar o caixa e conferir o resumo do fechamento.
- [ ] **B7.12** 🤝 Financeiro & análise: faturamento, ticket médio, ranking de produtos e mix de pagamentos refletindo os testes.
- [ ] **B7.13** 🤝 Notificações: confirmar se os avisos do painel aparecem conforme o esperado.

---

## Bloco 8 - Delivery e retirada

- [ ] **B8.1** 🤝 Ativar delivery no painel e abrir `/<slug>/delivery` em outro aparelho.
- [ ] **B8.2** 🤝 Conferir zonas, taxa de entrega e pedido mínimo.
- [ ] **B8.3** 🤝 Aplicar cupom de desconto válido e confirmar o recálculo; testar cupom inválido/expirado.
- [ ] **B8.4** 🤝 Adicionar itens, recarregar a página e confirmar que o carrinho persiste (`localStorage`).
- [ ] **B8.5** 🧑 Checkout online Mercado Pago (`delivery-checkout`) com pagamento de teste + confirmação pelo webhook.
- [ ] **B8.6** 🤝 Checkout em dinheiro na entrega com troco.
- [ ] **B8.7** 🤝 Página de rastreio `/delivery/track/<token>` atualiza por polling (15 s) conforme o status muda.
- [ ] **B8.8** 🤝 Pedido de delivery aparece no KDS com o toggle **Mostrar/Ocultar delivery** funcionando.
- [ ] **B8.9** 🤝 Avançar status do delivery até `delivered` (ou `cancelled`, se disponível na UI) e conferir reflexo no rastreio.

---

## Bloco 9 - Segurança, multi-tenant e LGPD

- [ ] **B9.1** 🤖 `pnpm test:db` verde (ou CI `db-tests` verde) - RLS multi-tenant e RPCs.
- [ ] **B9.2** 🤖 Com a chave anon do front, tentar `GET /rest/v1/orders`, `/bills` e `/payment_transactions` direto: deve retornar vazio/negado (RLS + grants da migração 20/35).
- [ ] **B9.3** 🤝 Chave de QR errada não abre comanda e não vaza SQL/erro cru.
- [ ] **B9.4** 🧑 Rate limit: enviar mais de 8 pedidos em 60 s na mesma mesa e confirmar a recusa `rate_limited` com mensagem amigável.
- [ ] **B9.5** 🧑 Com duas lojas/contas de teste, confirmar que membro da loja A não lê nem altera pedidos/produtos da loja B.
- [ ] **B9.6** 🧑 Papéis: logar como `cozinha` (só Cozinha/Notificações), `caixa` (Caixa/Fechamento/Notificações) e `garcom` (Garçom/Notificações).
- [ ] **B9.7** 🧑 Exclusão de conta LGPD (`account-delete`) usando **somente uma conta de teste**; confirmar anonimização/exclusão.
- [ ] **B9.8** 🧑 Antes de cliente real: remover produtos/pedidos/contas de teste e conferir que o cardápio de `santa-terezinha` está limpo.

---

## Bloco 10 - Observabilidade e resiliência

- [ ] **B10.1** 🧑 `VITE_SENTRY_DSN` configurado na Vercel; provocar um erro de teste e confirmar evento no Sentry (ou anotar que a monitoria está desligada).
- [ ] **B10.2** 🤖 Rota inexistente (`/app/nao-existe` e `/rota-inexistente`) cai no 404 correto, sem quebrar a SPA.
- [ ] **B10.3** 🧑 Testar no celular real: Safari iOS e Chrome Android (cardápio público + cliente na mesa).
- [ ] **B10.4** 🤝 Teste de rede: ficar offline, voltar online e confirmar que painel e cliente recuperam os dados (visibilitychange/online/polling).
- [ ] **B10.5** 🤝 Rajada de pedidos: criar 5 pedidos em sequência rápida e confirmar que o KDS atualiza sem travar e sem rajada de requisições (debounce de 600 ms por stream).
- [ ] **B10.6** 🧑 Conferir logs das Edge Functions após os testes de pagamento/assinatura.
- [ ] **B10.7** 🧑 Conferir `SITE_URL` na Vercel para `sitemap.xml`/`robots.txt` apontarem para o domínio correto.

---

## Registro de bugs / achados

Preencha uma linha por problema encontrado. Severidade: **P0** bloqueia uso real, **P1** atrapalha operação, **P2** melhoria.

| ID | Passo | Esperado | Obtido | Evidência (print/URL/log) | Severidade | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 001 | B5.3 | | | | | |
| 002 | B6.9 | | | | | |
| 003 | B7.10 | | | | | |

---

## Critérios de go / no-go para primeiro cliente real

- [ ] Bloco 0 concluído (front novo em produção e `nps_submit` exposta).
- [ ] Bloco 1 concluído (migrações/diagnóstico, `pg_cron`, Realtime e Edge Functions validados).
- [ ] Bloco 5 completo (cliente → pedido → status → conta → NPS) sem falha.
- [ ] Bloco 6 completo (KDS + beep + impressão + TV/garçom) sem falha P0/P1.
- [ ] Bloco 7 completo no método de pagamento que o cliente vai usar de verdade.
- [ ] `pnpm test:db` verde.
- [ ] Dados de teste removidos e páginas legais/dados da empresa publicados.
- [ ] Nenhum bug P0/P1 aberto na tabela acima.

---

## Comandos úteis

```powershell
# Qualidade local (rodar antes de qualquer commit/push)
pnpm format
pnpm typecheck
pnpm test
pnpm build

# Suíte RLS/pgTAP (precisa do Docker ligado)
pnpm test:db

# Dev local (a Vite já roda no preview em 8443)
pnpm dev
```

```sql
-- Conferir migração 36 rapidamente (Supabase SQL Editor)
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'orders'
   and column_name = 'stock_restored_at';

select tgname from pg_trigger
 where tgrelid = 'public.orders'::regclass
   and tgname = 'trg_restore_stock_on_cancel';

select p.proname from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'private' and p.proname = 'nps_submit';

select policyname from pg_policies
 where schemaname = 'public' and tablename = 'nps_ratings';
```

---

## Rotina de execução com a IA

1. Você escolhe o bloco: **“vamos no bloco N”**.
2. Eu executo o que dá para automatizar (Playwright no site/painel, comparação de bundle, chamadas de leitura, análise de logs) e te digo exatamente o que precisa ser feito no painel/Supabase/celular.
3. Você me devolve o resultado dos passos manuais (passou/falhou + print ou texto do erro).
4. Eu atualizo os checkboxes neste arquivo e registro os bugs na tabela.
5. Só depois de fechar os blocos 0, 1, 5, 6, 7 e 9 sem P0/P1 a gente marca **GO** para o primeiro cliente real.

## Referências

- `PUBLICACAO.md` - checklist de publicação/deploy
- `SISTEMA_ATUAL.md` - estado atual do sistema e migrações
- `docs/raio-x-sistema.md` - telas, abas e funcionalidades
- `docs/SEO_VITRINE_DEPLOY.md` - checklist de SEO
- `supabase/diagnostico_producao.sql` - diagnóstico somente leitura
