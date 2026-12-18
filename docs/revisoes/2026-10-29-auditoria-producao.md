# Auditoria Sênior Completa — Conformidade, Segurança, UX e Preparação para Produção

**Data:** 2026-10-29 · **Modo:** somente-leitura · **Escopo:** código do repositório (inclui mudanças de UI não commitadas), banco (18 migrações), edge functions, páginas públicas.

> Relatório consolidado de 6 frentes de exploração com verificação direta dos achados críticos.
> Autorização para correções: concedida pelo dono em 2026-10-29 ("pode salvar e pode comecar a fazer as fases").

---

## A. Resumo executivo

**Situação geral:** motor técnico sólido (RLS completo, webhooks com HMAC, segredos fora do código, pgTAP no CI, 152 testes verdes, zero XSS/SQL-injection). Onde o projeto não está pronto para lançamento comercial: camada jurídica/LGPD e acessibilidade — além de a cobrança ainda não estar configurada em produção.

| Métrica | Valor |
|---|---|
| Itens APROVADOS | 4 (itens 4, 11, 12, 14) |
| Itens PARCIAIS | 10 (itens 1, 3, 6, 8, 9, 10, 16, 17, 19, 20) |
| Itens REPROVADOS | 5 (itens 2, 7, 13, 15, 18) |
| Itens NÃO VERIFICADOS | 1 (item 5) |
| Conformidade estimada | ~48% |

**Principais riscos:** (1) vender sem dados da empresa/política de reembolso ofende CDC/Decreto 7.962; (2) sem fluxo de exclusão de dados viola LGPD art. 18; (3) cobrança não funciona em produção ainda; (4) leitura cross-tenant de pedidos por `anon` via UUID conhecido; (5) sem headers de segurança HTTP.

---

## B. Checklist individual — os 20 pontos

### 1. Formulários e LGPD — PARCIAL
- Cadastro exige aceite de Termos/Privacidade com checkbox e bloqueio sem aceite (`src/PublicSite.tsx:1268-1295`, `:1096-1098`); coleta mínima exemplar.
- Checkout de assinatura coleta e-mail, CPF/CNPJ e cartão **sem aviso de finalidade/privacidade** (`src/PlanCheckoutModal.tsx:335-368`).
- Aceite dos termos **não é persistido** (sem timestamp/versão — `src/lib/auth.ts:240-248`).
- Sem fluxo de exclusão de dados (ver item 18).

### 2. Contraste Visual — REPROVADO
- ~16 falhas WCAG 1.4.3: `white/35` s/ `#18342d` = 2,99:1 (`src/App.tsx:2052`); `#849388` s/ `#f8f8f5` = 3,03:1; placeholder `#a5aea5` = 2,28:1 (`src/index.css:116`); `#9aa19c` s/ branco = 2,64:1 (`src/App.tsx:2131`); `white/70` s/ `#9a3412` = 4,39:1 (`src/PlanBlockedBanner.tsx:94`).
- 474 hex distintos em 1316 ocorrências; sem tokens `@theme` no Tailwind v4.

### 3. Política de Privacidade — PARCIAL
- Existe e é substancial (`src/PublicSite.tsx:1409-1442`), mas a própria página declara "Texto informativo de demonstração" (`:1454-1457`); sem canal de contato real, sem DPO, sem prazo de resposta; não menciona Sentry (`src/lib/monitoring.ts:16`).

### 4. Google Analytics — APROVADO
- Zero rastreadores; injetor condicional do plugin existe mas desligado (sem chave `analytics` em `.figma/make/site.json`; `vite.config.ts:275-296`). Ausência não é problema.

### 5. Direitos das Imagens — NÃO VERIFICADO
- Nenhuma URL externa; ícones = só lucide-react; fontes Google (OFL). Fotos em `public/images/*` sem documentação de origem/licença (EXIF zerado).

### 6. Termos de Uso — PARCIAL
- Página real (`src/PublicSite.tsx:1378-1408`); mesmo banner de "demonstração"; sem lei aplicável/foro/dados da contratante.

### 7. Acessibilidade (WCAG 2.2 AA) — REPROVADO
- Sem skip-link (`.figma/make/site.json:12` → `addBypassLinks: false`).
- Zero `aria-describedby` em todo `src/` (erros não associados aos campos).
- Labels desassociados/ausentes: `src/QrStudio.tsx:509,537,585,632,679,708,721`; `src/Cashier.tsx:174,188,301,1223,1254`; `src/Operations.tsx:1216,1497,1630,2665,3301`.
- Modais sem Esc (só `Notifications.tsx:115`, `PlanCheckoutModal.tsx:196`, `Operations.tsx:1387`) e **nenhum com trap de foco**.
- `animate-pulse` sem guarda `prefers-reduced-motion` (`src/PlanBlockedBanner.tsx:85`, `src/ImageField.tsx:69`).
- Botão só-ícone sem `aria-label`: `src/QrStudio.tsx:417-420`. `aria-label` em `<div>` sem role: `src/Customer.tsx:1146`.
- Fortes: 30/30 `<img>` com `alt`; controles nativos; `role="alert"/"status"` em pontos-chave; foco global visível (`src/index.css:27-34`).

### 8. Coleta Mínima de Dados — PARCIAL
- OK: cadastro mínimo; cliente final só nome; checkout só o exigido pelo MP.
- "Cidade" sem finalidade visível (`src/Settings.tsx:730`); senha de Wi-Fi em texto livre em QR público sem aviso (`src/QrStudio.tsx:722-729`); nenhum formulário de contato/suporte no site.

### 9. Botões Claros — PARCIAL
- OK: ~30 pontos com busy/disabled; ações destrutivas grandes com confirmação.
- 27 `window.alert` (`Operations.tsx:811,833,951…`; `App.tsx:1794,1805`; `Cashier.tsx:474,496,510`); duplo clique possível (`Operations.tsx:1616,1655,1589`; `Cashier.tsx:1020`); excluir categoria sem confirmação (`Operations.tsx:1474`); erros técnicos crus (`src/lib/auth.ts:166,350` → `Settings.tsx:379`).

### 10. Consentimento de Cookies — PARCIAL
- Nenhum rastreador ativo → banner não obrigatório hoje; política afirma ausência (`PublicSite.tsx:1439`). Sessão em localStorage (`src/lib/backend.ts:3-10`). Sentry opcional e não citado na política; estado em produção NÃO VERIFICADO.

### 11. Depoimentos Reais — APROVADO
- Nenhuma prova social inventada; NPS é coleta interna do restaurante (`src/Customer.tsx:951-1024`).

### 12. Scripts de Rastreamento — APROVADO (observações)
- Único script de terceiro em runtime: SDK MP `https://sdk.mercadopago.com/js/v2` sem versão fixada (`src/lib/mpSdk.ts:11`); loader com timeout/fallback (`mpSdk.ts:50-77`). Fontes Google sem `preconnect` (performance).

### 13. Dados da Empresa — REPROVADO
- Rodapé só "© QR Mesa Cardápio" (`PublicSite.tsx:1761-1762`). Zero CNPJ/razão/endereço/e-mail público. Decreto 7.962/2013 art. 3º exige identificação do fornecedor em comércio eletrônico.

### 14. Textos Alternativos — APROVADO
- 30/30 `<img>` com `alt`; decorativos `alt=""` corretos. Deslize único: `QrStudio.tsx:417-420` (title sem aria-label).

### 15. Política de Reembolso/Cancelamento — REPROVADO
- Inexistente. CDC art. 49 (arrependimento em venda à distância) e assinatura recorrente sem política de estorno.

### 16. Leis Aplicáveis — PARCIAL
- LGPD: sem canal do titular, sem exclusão, sem retenção operacionalizada, consentimento não provado. CDC/Decreto 7.962: sem dados do fornecedor, sem reembolso, sem atendimento. Direitos autorais: fontes ok; fotos sem procedência. Validação jurídica pendente.

### 17. Navegação por Teclado — PARCIAL
- Tudo nativo (`button/a/input`); sem skip-link; maioria dos modais sem Esc/trap; `aria-label` ignorado em `<div>` (`Customer.tsx:1146`). Teste manual NÃO VERIFICADO.

### 18. Exclusão de Dados — REPROVADO
- Nenhum fluxo no front nem functions (`admin-users/index.ts:117-166` só faz invite/promote).
- Schema bloqueia: `products.category_id ON DELETE RESTRICT` (`01_schema.sql:77`) × cascade de categories; idem `orders.table_id`/`bills.table_id`/`payment_transactions.table_id` RESTRICT × cascade de restaurantes.
- Arquivos do bucket `assets/{restaurant_id}/` ficariam órfãos no delete.

### 19. Promessas Comprováveis — PARCIAL
- "0% comissão", "100%", "ilimitados" sem ressalva de uso justo (`PublicSite.tsx:92,103,341-350`); trial abusivo já alertado (`docs/revisoes/2026-10-28-rodada1-ia-externa.md:27,45`).

### 20. Integrações de Terceiros — PARCIAL
- Fortes: nenhum segredo no código/env de front; service_role só em functions; webhooks com HMAC + idempotência; erros MP traduzidos.
- Fracos: HMAC com `===` (`payments-webhook/index.ts:85`, `plans-webhook/index.ts:87`); **sem headers de segurança** (`vercel.json` = só rewrites); produção não funcional (`mp_public_key`/`mp_webhook_secret` vazios, webhooks não registrados, `payment_secrets` vazio, migrações 16-18 sem confirmação); sem rate limit por IP em `create_order`.

---

## C. Problemas por prioridade

### CRÍTICO
1. Cobrança não configurada em produção (config — dashboard MP + SQL).
2. Sem dados da empresa/contato (Decreto 7.962 art. 3º).
3. Sem Política de Reembolso/Arrependimento (CDC art. 49).
4. Sem fluxo de exclusão de dados (LGPD art. 18) + RESTRICT bloqueia delete (`01_schema.sql:77`).
5. Documentos legais autodeclarados "demonstração" (`PublicSite.tsx:1454-1457`).

### ALTO
6. Select cross-tenant de pedidos por `anon` (`01_schema.sql:488-497`; `14:1044-1059`).
7. Sem headers de segurança HTTP (`vercel.json`).
8. Acessibilidade: skip-link, erros de form, modais, contraste.
9. `profiles` legível por qualquer autenticado (`01_schema.sql:356-358`) — decisão consciente necessária.
10. Checkout sem aviso de privacidade (`PlanCheckoutModal.tsx:335-368`).
11. Rate limit por IP ausente em `create_order`.

### MÉDIO
12. 27 `window.alert` + erros técnicos crus.
13. Botões async sem busy; excluir categoria sem confirmação.
14. Sentry fora da política e do `.env.example`.
15. SDK MP sem versão fixada.
16. Senha de Wi-Fi em QR público sem aviso.
17. Aceite de termos sem prova persistida.
18. "Ilimitados/100%" sem ressalva.
19. Contraste + `animate-pulse` sem guarda.
20. HMAC `===` em vez de comparação à prova de tempo.

### BAIXO
21. `window.confirm` nativo; duplicação de card/erros/modais; 474 hex sem tokens; monstros de 3.379/2.266 linhas; imports mortos; `aria-label` no QrStudio; índices `external_id`/`upper(code)`; migração 11 re-executável quebra 12/16; sem `preconnect`; `.env.example` sem `VITE_SENTRY_DSN=`.

---

## D. Plano de correção (ordenado)

| # | Problema | Prior. | Arquivos | Solução | Concluir quando | Teste |
|---|---|---|---|---|---|---|
| 1 | Cobrança fora do ar em produção | CRÍT | dashboard MP + SQL | Preencher `platform_secrets`, registrar 2 webhooks, `payment_secrets` por loja, mig 16-18 | Ciclo liquida em sandbox e produção | Cartão de teste + Pix |
| 2 | Dados da empresa ausentes | CRÍT | `PublicSite.tsx` | Rodapé + Termos com CNPJ/razão/endereço/e-mail | Visível em landing e Termos | Confronto com CNPJ real |
| 3 | Sem reembolso | CRÍT | `PublicSite.tsx` | Página Cancelamento/Reembolso | Rota publicada e linkada | Revisão jurídica |
| 4 | Sem exclusão de dados | CRÍT | migração, `Settings.tsx`, function nova | CASCADE onde couber + "Excluir conta" (purge auth/storage/MP) | Conta excluída sem erro/órfãos | pgTAP delete de loja completa |
| 5 | Textos legais "demonstração" | CRÍT | `PublicSite.tsx:1454-1457` | Revisão jurídica → banner removido | Após parecer | Confronto página×produto |
| 6 | Select cross-tenant | ALTO | migração | Amarrar select anon à sessão de mesa aberta | Anon só lê a própria mesa | pgTAP 2 lojas |
| 7 | Headers de segurança | ALTO | `vercel.json` | CSP, X-Frame-Options, Referrer-Policy, HSTS | Headers em `curl -I` | Load do site + MP sob CSP |
| 8 | Acessibilidade | ALTO | `index.css`, `App.tsx`, modais | skip-link, aria-describedby, Esc+trap, contraste, motion-reduce | Checklist estático verde | Teclado + NVDA + Lighthouse |
| 9 | `profiles` aberto | ALTO | migração | Decidir restringir ou documentar | Policy escolhida | pgTAP |
| 10 | Checkout sem aviso | ALTO | `PlanCheckoutModal.tsx` | Aviso + links Termos/Privacidade | Visível no modal | Teste visual |
| 11 | Rate limit pedido | ALTO | function/migração | Limite por IP/mesa | Flood é recusado | Teste controlado |
| 12-20 | Médios | MÉD | (lista acima) | toasts, busy, Sentry, pin SDK, aviso Wi-Fi, aceite, uso justo, timingSafeEqual | Cada item em review | Suíte + visual |
| 21 | Baixos | BAIX | — | Backlog contínuo | — | Pipeline verde |

---

## E. Avaliação de produção

- **Pronto para produção?** Não para lançamento comercial; sim para beta controlada — e a operação de cobrança ainda não está ligada.
- **Impedimentos?** Sim: os 5 itens CRÍTICOS.
- **Dados protegidos?** Parcialmente (backend forte; lacunas: cross-tenant, profiles aberto, sem purge, sem headers).
- **LGPD adequada?** Não ainda (canal, exclusão, retenção, consentimento, política final).
- **UX profissional?** Sim no geral; rebaixam alerts, contraste, acessibilidade, sem contato/suporte.
- **Jurídico?** Validar CDC/Decreto 7.962 (identificação e reembolso), cláusulas dos Termos, DPA Supabase/MP, "ilimitado".
- **Antes de usuários reais:** (1) ligar cobrança; (2) dados da empresa + reembolso + termos finais; (3) exclusão de dados; (4) headers + amarração do select de pedidos; (5) acessibilidade mínima.

---

## Status das correções

- [x] Relatório salvo (2026-10-29).
- [x] Fase 1 (código, autorizada): exclusão de dados (item D-4: migração `19_exclusao_conta.sql`, teste `09_exclusao_conta.sql` com 12 asserções, edge function `account-delete`, zona de risco no Settings), headers de segurança (D-7: `vercel.json` CSP/HSTS/nosniff/frame-ancestors), aviso no checkout (D-10: `PlanCheckoutModal` com links Termos/Privacidade + teste TDD). Front: 153 testes verdes; banco: 75 asserções PASS.
- [x] Fase 2 (código, autorizada): acessibilidade mínima (D-8: skip-link "Pular para o conteúdo" + `prefers-reduced-motion` global; 16 falhas de contraste corrigidas com as cores já verificadas `#617460`/`#55715a`; Esc + foco inicial em 8 diálogos — o alertdialog de ociosidade do Customer permanece bloqueante por design; `aria-describedby`/`aria-invalid` no formulário de auth, no `PasswordFields` e na exclusão de conta) + select cross-tenant (D-6: migração `20_leitura_mesa_por_segredo.sql` com as RPCs `private.table_orders`/`private.table_bill` amarradas ao `qr_secret`, policies QR de leitura removidas, front lê via RPC com fallback, polling 10s/8s para o anon que não recebe mais Realtime). Teste novo `10_mesa_qr_leitura.sql` (10 asserções) e `04_orders`/`05_caixa` atualizados. Front: 153 testes verdes; banco: **85 asserções PASS** (11 arquivos). **Deploy: front PRIMEIRO (fail-open), depois a migração 20.**
- [x] Fase 3 (código, autorizada): itens médios (D-9, D-11…D-20) — **D-9** `profiles` restrito (migração `21_restringe_profiles.sql`: policy próprio perfil + equipe da mesma loja; diretório por e-mail vira RPC `private.find_profile_by_email`, só dono/gerente, match exato; teste `11_profiles.sql` 10 asserções; front com fallback); **D-11** rate limit de 8 pedidos/mesa/60s em `create_order` (migração `22_rate_limit_pedido.sql`, teste `12_rate_limit.sql` 5 asserções, `rate_limited` traduzido no front); **D-12** 27 `window.alert` → toasts globais (`src/lib/toast.ts` + `Toasts.tsx` montado no `main.tsx`) e `friendlyError` contra erros técnicos crus; **D-13** confirmação ao excluir categoria + busy no "Remover da equipe" (demais ações já tinham guard); **D-14** Sentry citado na Política de Privacidade e `VITE_SENTRY_DSN=` no `.env.example` (arquivo nunca commitado); **D-15** SDK MP fixado em `public/mp-sdk/v2-2026-10-30.js` (snapshot oficial Apache-2.0, SHA-256 igual entre Chrome/Safari, fallback fail-open para a URL oficial); **D-16** aviso de senha de Wi-Fi no QrStudio; **D-17** prova do aceite (`terms_accepted_at`/`terms_version`/`privacy_accepted_at` em `user_metadata` no ato do `signUp`); **D-18** ressalva dos "ilimitados" nos planos; **D-20** HMAC à prova de tempo (`_shared/signature.ts` nos dois webhooks). Front: 159 testes verdes; banco: **100 asserções PASS** (13 arquivos). **Deploy: front PRIMEIRO, depois migrações 21 e 22; em seguida habilitar `find_profile_by_email` em Settings → API → Functions.**
- [ ] Dependências do dono: D-1 (MP), D-2/3/5 (jurídico/empresa), **deploy da migração 19 e da função `account-delete`**, **deploy do front (Fases 1+2) e depois da migração 20**.
