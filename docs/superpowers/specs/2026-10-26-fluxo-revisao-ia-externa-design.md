# Fluxo de revisão por IA externa — design (2026-10-26)

## 1. Contexto e decisões

Já existe o `RELATORIO_REVISAO_EXTERNA.md` (versão 1 do "mandar pra outra IA
ver com outros olhos"), mas ele tem dois problemas: está **desatualizado**
(diz 8 commits/69 testes/sem push; hoje ~30 commits/150 testes/CI verde/no
ar) e é **cego pro código** ("não precisa de acesso ao código" — a IA revisa
só o desenho).

Decisões registradas na conversa:

- **Canal: upload em chat** (ChatGPT/Claude/Gemini) — o usuário anexa um
  arquivo; não há repo nem agente do outro lado.
- **Ângulo: tudo** — técnico (arquitetura/código/segurança/testes) +
  produto/UX + negócio/crescimento, com prioridades separadas na resposta.
- **Forma 2 — pacote `.md` único curado**: um arquivo só com contexto +
  código selecionado. Descartadas a Forma 1 (zip + contexto) e a Forma 3
  (híbido zip+embutidos) — o usuário escolheu arquivo único.
- **Orçamento de janela**: o código inteiro são ~1,2 MB ≈ 350 mil tokens
  (cabe em janela nenhuma). O pacote é curado para caber: modo padrão
  ~540 KB ≈ 156 mil tokens (**ideal Claude/Gemini**) e `--enxuto` ~395 KB
  ≈ 113 mil tokens (janelas de 128k, ex.: ChatGPT). O script imprime o
  tamanho gerado e **avisa** quando estourar o alvo do modo (não bloqueia).
- **`RELATORIO_REVISAO_EXTERNA.md` sai do repo** — o conteúdo dele migra
  para o gerador, que passa a ser a fonte sempre atualizada; histórico fica
  no git.

## 2. Artefato e comando

- `pnpm revisao` → `node scripts/export-review.mjs` → gera
  **`revisao-pacote.md`** na raiz do projeto.
- `pnpm revisao --enxuto` → mesma coisa com a lista reduzida (ver §4).
- `revisao-pacote.md` entra no `.gitignore` (é gerado, regenerável; nunca
  commitado).
- O script imprime ao final: modo, nº de arquivos incluídos, total em KB,
  estimativa de tokens (`bytes / 3.5`) e aviso se > alvo do modo
  (padrão ≤ 160 mil, enxuto ≤ 115 mil).

## 3. Estrutura do pacote (blocos, nesta ordem)

**A. Instruções à IA revisora.** Papel: engenheiro externo revisando o
produto com olhos de fora. Ângulos: técnico + produto + negócio. **Contrato
de saída**: (1) primeiros os **Top 10 achados** ordenados por prioridade;
(2) depois a tabela completa `prioridade (P0..P3) | área (arquitetura |
código | segurança | testes | produto | negócio) | arquivo:linha | achado |
evidência | sugestão`; (3) honestidade obrigatória — citar `arquivo:linha`
real ou marcar explicitamente *"não verifiquei"*; proibido inventar arquivo;
(4) fechar com "o que você bloquearia antes do primeiro cliente pagante".

**B. Estado real (injetado pelo gerador).** O que é o produto (do README),
planos (Básico 49,90 / Profissional 89,90, trial 7 dias), stack, papéis
(dono/gerente/cozinha/caixa + super admin), e o estado: data, nº de commits
(`git rev-list --count HEAD`), nº de testes (contagem de `it(`/`test(` em
`*.test.*`), migrações do banco aplicadas (todas, até a 16) + **17 criada e pendente**,
deploys
pendentes (functions `plans-checkout`/`plans-subscribe`, public key MP,
envs da Vercel), CI verde, repo no GitHub e README no ar.

**C. Decisões intencionais** (lista de dados — "não é bug, é de propósito").
Migradas do RELATORIO §5 + as novas do checkout transparente:
INSERT direto em `orders` revogado (RPC `private.create_order`); schema
`private` como única porta; `service_role` fora do front; fail-open no gate;
Pix estático montado no front; `--no-verify-jwt` só nas funções de
callback do gateway; Sentry opcional por import dinâmico; RPC falhou →
**200 `activated:false`** (front cai no verify — nunca 500, para não gerar
2ª assinatura com token queimado); parcelas travadas em 1x; modal só na
landing (banner/Settings seguem redirect hospedado); site indexável via meta
por rota em JS (Google executa JS) e `robots.txt`/`sitemap.xml` emitidos pelo
plugin do `vite.config.ts`.

**D. Perguntas concretas** (lista de dados). As 8 do relatório, atualizadas
(RLS multi-tenant, antifraude do pedido, desenho do preapproval, Pix estático,
fail-open, abuso de trial sem cartão, custo das RPCs centralizadas, "pronto
pro ar?") + as novas: loop do cartão (402 → retry livre, ativação diferida →
verify máx. 1x, verify não resolve → fase "falha" com fallback hospedado);
idempotência/race do `register_plan_payment` × webhook × verify; SEO
(meta por rota, sitemap com lista fixa de rotas, mesa/404 `noindex`);
precificação e conversão da landing (planos, trial, CTAs); retenção/onboarding
do restaurante pequeno.

**E. Código curado** — cada arquivo precedido por `--- FILE: <caminho> ---`.

## 4. Curadoria (regras fixas no gerador)

**A curadoria é uma allowlist:** só entra o que está nas listas abaixo; tudo
o que não estiver listado (inclusive arquivos não citados, como
`src/main.tsx`, `src/index.css` e `README.md`) fica de fora.

**Entra no modo padrão:**

1. `src/lib/**` (toda a lógica, **incluindo testes** — ângulo testes);
2. `supabase/functions/**` (todas, incluindo `_shared`);
3. SQL núcleo: `01_schema`, `04_trial_assinatura`, `11_seguranca_comanda`,
   `14_pagamentos_checkout`, `15_plano_checkout`, `16_qr_segredo_mesa`,
   `17_chave_publica_mp`;
4. UI de produto: `src/PublicSite.tsx` (landing/planos/cardápio público) e
   `src/PlanCheckoutModal.tsx` (checkout transparente);
5. Configs de build/deploy: `vite.config.ts`, `package.json`,
   `tsconfig.json`, `vitest.config.ts`, `vercel.json`, `index.html`.

**`--enxuto` remove:** testes de `src/lib`, SQL `04`/`11`/`16`,
`PublicSite.tsx` (fica só o técnico — `PlanCheckoutModal` permanece).

**Nunca entra (exclusões explícitas):** `src/App.tsx`, `src/Operations.tsx`,
`src/Cashier.tsx`, `src/Customer.tsx`, `src/QrStudio.tsx`, `src/MenuStudio.tsx`,
`src/Settings.tsx`, `src/QrFrame.tsx` (UI extensa ~500 KB — anotada no bloco B
como "fica de fora; peça na rodada 2 se quiser"), `src/imports/**` (PDF),
`src/data.ts` (demo), `public/**`, `pnpm-lock.yaml`, `docs/**`,
`supabase/diagnostico_producao.sql`, `supabase/fix_storage_assets.sql`,
qualquer `.env*`.

## 5. Fechamento do ciclo (o que faz ser fluxo)

`docs/revisoes/README.md` (versionado) com os 5 passos:

1. `pnpm revisao` → gera o pacote (ou `--enxuto` conforme a IA);
2. anexar `revisao-pacote.md` no chat da IA revisora;
3. salvar a resposta integral em `docs/revisoes/AAAA-MM-DD-<ia>.md`;
4. triar os achados — os que valem viram plano em
   `docs/superpowers/plans/` (fluxo superpowers já usado no projeto);
5. rodada 2: `pnpm revisao` de novo (pacote regenerado com o estado novo) e
   repetir.

## 6. Implementação e testes (TDD)

- **Lógica pura em `src/lib/revisao.ts`** (nunca importada pelo app → fora
  do bundle): `MODO_PADRAO`/`MODO_ENXUTO` (listas de include/exclude),
  `selecionarArquivos(files, modo)` → `{incluidos, excluidos}`,
  `estimarTokens(bytes)`, `montarPacote(estado, selecionados)` → string com
  os blocos A–E na ordem, e as constantes de dados (decisões §3C, perguntas
  §3D).
- **Invólucro `scripts/export-review.mjs`**: lê `git ls-files` + tamanhos,
  calcula commits/testes, popula o estado, chama a lógica, escreve
  `revisao-pacote.md`, imprime o relatório (§2). Sem regra de negócio.
- **Testes** (`src/lib/revisao.test.ts`, Vitest): seleção inclui o mandatório
  e exclui o proibido; `--enxuto` realmente reduz (PublicSite/testes/SQL
  saem); montagem contém os 5 blocos na ordem com FILE separators; decisões e
  perguntas presentes; `estimarTokens` coerente; orçamento estourado → aviso.
- Pipeline como sempre: `pnpm format | typecheck | test | build` verde,
  commit por etapa.

## 7. Fora de escopo

- Zip/ Forma 1 e híbrido/ Forma 3 (descartados pela escolha do usuário).
- Chamar API de IA automaticamente ou extrair a resposta da IA (é manual).
- Versionar o pacote gerado ou as respostas salvas por script.
- Remover `.figma` (mantido: `site.json` é obrigatório no build).

## 8. Critérios de aceite

- `pnpm revisao` gera `revisao-pacote.md` com os blocos A–E na ordem, com a
  lista padrão incluída, as exclusões respeitadas e separadores `FILE`;
- `pnpm revisao --enxuto` reduz o pacote (~113 mil tokens) e o relatório
  imprime modo/KB/tokens/aviso;
- testes novos verdes e pipeline completo verde;
- `revisao-pacote.md` ignorado pelo git; `docs/revisoes/README.md` com os 5
  passos; `RELATORIO_REVISAO_EXTERNA.md` removido;
- tudo commitado e pushado.
