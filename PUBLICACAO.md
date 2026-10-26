# QR Mesa Cardápio — checklist de publicação

Estado atual: **migrado para Supabase, banco 100% em produção e assinatura implementada**. `pnpm typecheck`, `pnpm build` e `pnpm format` passando (oxfmt atualizado para `0.71.0` — a `0.2.0` corrompia literais de tipo de uma linha, apagando `;` e parênteses).

Plano completo de produção (Fases 0–6): `docs/superpowers/specs/2026-10-07-producao-100-implementacao.md`.
Estado do banco verificado em **2026-10-07** com o `supabase/diagnostico_producao.sql`: **todas as migrações aplicadas** (01…15), storage OK, realtime OK, super admin OK — ver seção 4.

---

## 1. O que já foi feito

### Ambiente e build

- [x] Dependências instaladas (`pnpm install`) — o repositório estava sem `node_modules`, o que fazia o typecheck falhar com `TS2688 Cannot find type definition file for 'node'`.
- [x] `npx tsc --noEmit` → exit 0.
- [x] `pnpm build` → gera `dist/` sem erros.
- [x] **Corrigido o script `format`**: era `"oxfmt"` sem caminho, e o oxfmt sem argumento formata o diretório inteiro — inclusive `node_modules/` e `dist/`. Isso corrompia os `.d.ts` e quebrava o typecheck. Agora é `"oxfmt src vite.config.ts index.html"`.

### Marca renomeada: `mesa.` → **QR Mesa Cardápio**

Wordmark: `QR Mesa` na cor de base + `Cardápio` em destaque (`#9ccb5a` / `#c8f179`).

- [x] `src/PublicSite.tsx` — componente `Brand` (usado no cabeçalho e no rodapé do site público) + `aria-label`
- [x] `src/PublicSite.tsx` — Termos de Uso (2 textos) e © do rodapé
- [x] `src/App.tsx` — cabeçalho da visita por QR (`/mesa/:id`)
- [x] `src/App.tsx` — cabeçalho do super admin (`/super-admin`)
- [x] `src/App.tsx` — sidebar do painel (o chip `m` foi substituído pela logo)
- [x] `src/Operations.tsx` — cartão de QR impresso e grade de QR Codes → forma curta **QR Mesa** (espaço apertado nos cards)
- [x] `package.json` → `"name": "qr-mesa-cardapio"`
- [x] `AGENTS.md` título
- [x] Fallback do título em `vite.config.ts`
- **Mantido** "Casa do Pátio" — é o restaurante demo (tenant), não a marca da plataforma.

> Ocorrências restantes de "mesa" no código são o substantivo (mesa do restaurante) e foram mantidas de propósito.

### Logo

- [x] Arquivo movido da raiz para `public/images/logo.webp` (o nome `Gemini_Generated_Image_...webp` saiu da raiz).
- [x] Verificado: o WebP tem canal alfa real (`VP8X` flag alpha + chunk `ALPH`) — **fundo transparente**, serve em fundo claro e escuro.
- [x] Aplicada em: sidebar do painel, cabeçalho do super admin, cabeçalho e rodapé do site público.

### SEO / HTML

- [x] `.figma/make/site.json`: `title`, `description`, `language: "pt-BR"`, `robots.index: true`
- [x] Antes: sem título (caía no default "Figma Make App"), `lang="en"` e `robots.txt` com `Disallow: /` (site **bloqueado** para buscadores).
- [x] Head completo no build (2026-10-23): `description`, `og:title/description/type/site_name/locale/image/url`, `twitter:card/title/description/image`, `canonical` e `lang="pt-BR"` — `canonical`/`og:url`/`og:image` usam a env **`SITE_URL`** (sem ela saem relativos/faltando).
- [x] `robots.txt` emitido pelo plugin do `vite.config.ts` (fonte única; `public/robots.txt` removido): `Allow: /` + linha `Sitemap:` quando `SITE_URL` existe.
- [x] `sitemap.xml` gerado no build com `SITE_URL` (rotas da plataforma: `/`, `/planos`, `/cadastro`, `/login`, `/termos`, `/privacidade`).
- [x] Meta POR ROTA na SPA (`src/lib/seo.ts`): título/descrição/canonical/`og:url` por página, rotas de mesa do QR e 404 saem `noindex`, cardápio usa o nome do restaurante — o Google executa JS e lê o DOM pós-render.

### Rotas / Vercel

- [x] `vercel.json` com rewrite SPA `/(.*) → /index.html`.

  **Por quê:** o app usa `window.location.pathname` como roteador. Sem esse rewrite, abrir `https://seu-dominio/mesa/4`, `/app/kitchen`, `/planos` ou `/termos` direto (refresh, link do QR Code, bookmark) retorna **404**. O QR impresso na mesa depende disso.
  O Vercel aplica `rewrites` **depois** de servir arquivos estáticos, então `/images/*` e `/assets/*` continuam funcionando.

---

## 2. Como publicar na Vercel

### Opção A — pela interface (mais simples)

1. Suba o projeto para um repositório no GitHub.
2. Em [vercel.com/new](https://vercel.com/new), importe o repositório.
3. Vercel detecta o Vite automaticamente. Confirme:
   - **Framework Preset:** Vite
   - **Build Command:** `pnpm build`
   - **Output Directory:** `dist`
4. Deploy. Pronto.

### Opção B — pela CLI

```bash
pnpm install
pnpm build          # valida antes de subir
npx vercel          # login + link do projeto
npx vercel --prod   # deploy de produção
```

### Depois do deploy — checklist de verificação

- [ ] Variáveis de ambiente na Vercel: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` e `SITE_URL=https://<dominio>` (faz `og:image`, `canonical`, `og:url` e a linha de `Sitemap` do `robots.txt` saírem com URL absoluta — **sem ela o sitemap não é gerado**)
- [ ] `https://<dominio>/` abre com o título **QR Mesa Cardápio**
- [ ] `https://<dominio>/robots.txt` retorna `Allow: /` + `Sitemap: https://<dominio>/sitemap.xml`
- [ ] `https://<dominio>/sitemap.xml` lista as rotas da plataforma
- [ ] **Google Search Console**: adicionar propriedade do domínio (verificação por DNS ou meta tag), enviar `https://<dominio>/sitemap.xml` em *Sitemaps* e pedir indexação da home e de `/planos`
- [ ] Testar o *Robots.txt Tester* / *URL Inspection* do Search Console na home: precisa estar **Allowed** e com `canonical` próprio
- [ ] Abrir em aba anônima `https://<dominio>/mesa/4` (refresh + link do QR) → **não** pode dar 404 (demo)
- [ ] Abrir `https://<dominio>/cardapio/<slug-real>` e `.../mesa/1` de um restaurante criado no painel
- [ ] `https://<dominio>/planos` e `/termos` carregam
- [ ] Logo aparece na sidebar e no cabeçalho/rodapé do site
- [ ] Imprimir QR (`Caixa & mesas` → Imprimir) gera os QR Codes com a URL correta do domínio
- [ ] **S8 anti-fraude**: publicar o front novo → expor o schema `private` em Settings → API → Exposed schemas → rodar `supabase/11_seguranca_comanda.sql` no SQL Editor (ordem invertida deixa o QR sem conseguir pedir)
- [ ] **S9 ociosidade + expulsão**: rodar `supabase/12_sessao_ociosa.sql` → ligar `keep_table_session` e `end_table_session` em Settings → API → *Functions* → (opcional, recomendado) rodar `supabase/13_pg_cron.sql` — ele liga a extensão **e** agenda o job `s9-mesa-ociosa`; só habilitar `pg_cron` em Database → Extensions não agenda nada → **só então** publicar o front (a ordem é invertida em relação ao S8, ver item `12` abaixo)

---

## 3. Comandos úteis

```bash
pnpm dev        # dev server (porta 8443)
pnpm build      # build de produção → dist/
pnpm preview    # serve o dist localmente
pnpm format     # formata apenas src/, vite.config.ts e index.html
npx tsc --noEmit  # typecheck
```

---

## 4. Pendências reais (antes de virar produto de verdade)

### 🔴 Bloqueadores de produto — resolvidos nesta migração

- [x] **Backend / banco de dados (Supabase).** Schema completo em `supabase/01_schema.sql` (11 tabelas, RLS, helpers no schema `private`, Realtime). Camada de dados em `src/lib/realdata.ts` + hooks em `src/lib/hooks.ts` (Realtime por `restaurant_id` / `table_id`).
  - **Demo continua estático** (sem seed): `/cardapio/casa-do-patio` e `/mesa/:n` usam `src/data.ts` + `localStorage`/`BroadcastChannel`. Todo o resto é dado real.
- [x] **Autenticação real (Supabase Auth).** `/cadastro` cria conta + restaurante + dono + mesas padrão (trigger `on_auth_user_created`); `/login` entra no painel; `/admin/login` exige `app_metadata.role = 'super_admin'`.
- [x] **Multi-tenancy.** Cardápio público por slug (`/cardapio/:slug`), QR por mesa (`/cardapio/:slug/mesa/:n`), dados isolados por `restaurant_id` via RLS.
- [x] **Permissões por função.** dono/gerente (todas as seções), cozinha (só KDS), caixa (só caixa), super admin (`/super-admin`). Guards no roteador do `src/App.tsx`.

### 🔴 Ainda falta (fora do código)

> **Banco 100% em produção — verificado em 2026-10-07** pelo `supabase/diagnostico_producao.sql`
> (somente leitura) rodado no SQL Editor: **todas as migrações aplicadas** (`01` com storage,
> `02`, `03`, `04`, `05`, `07`, `08`, `09`, `10`, `11`, `12`, `13` com job `* * * * *` do S9,
> `14` e `15`), bucket `assets` público, super admin promovido, publicação `supabase_realtime`
> com `bills`/`payment_transactions`/`subscription_payments`, schema `private` exposto e as 12
> RPCs com grants corretos por papel (anon só no caminho do QR; authenticated nas do caixa;
> `register_plan_payment` só service_role). **Nada de SQL a rodar.**
> As ordens de deploy obrigatórias (S8/S9/`--no-verify-jwt`) estão na tabela de riscos de
> `docs/superpowers/specs/2026-10-07-producao-100-implementacao.md`.

- [x] **Storage `assets`** — corrigido em 2026-10-07 (`fix_storage_assets.sql`): bucket público
      com 5 MB confirmado; upload de logo/banner/foto de produto volta a funcionar no próximo
      deploy do front.
- [x] **`supabase/04_trial_assinatura.sql`** — aplicada (`trial_ends_at` presente em `restaurants`).
- [x] **`supabase/10_impressao.sql`** — aplicada (`print_settings` presente em `restaurants`).
- [x] **`supabase/13_pg_cron.sql`** — job do S9 agendado de minuto em minuto (fecha mesa ociosa
      sem pedidos e limpa o PIN).
- [x] **Super admin promovido** (1 conta) **e publicação realtime** de `bills`/
      `payment_transactions` (+ `subscription_payments`, da migração 15) — PWA/caixa recebem
      "Pagamento confirmado" ao vivo.
- [ ] **Re-deploy das edge functions do S10 com `--no-verify-jwt`** — hoje `pix-charge` e
  `payments-webhook` respondem `sb-error-code: UNAUTHORIZED_NO_AUTH_HEADER` vindo do **gateway**
  (verify-jwt ligado), o que recusa o callback OAuth do Pix e o POST do Mercado Pago:
  ```bash
  supabase functions deploy pix-charge --no-verify-jwt
  supabase functions deploy payments-webhook --no-verify-jwt
  supabase functions deploy admin-users            # este mantém verify-jwt (é chamado com JWT)
  ```
  Tokens do gateway ficam no banco, não no env da função: `private.payment_secrets`
  (`mp_access_token`, `mp_webhook_secret`, `itau_*`, `inter_*`), preenchida pelo suporte/parceria.
  Quando ligar o Mercado Pago de verdade, registrar o endpoint no painel do MP:
  `https://<ref>.supabase.co/functions/v1/payments-webhook`.
- [x] **`supabase/15_plano_checkout.sql` aplicada** em 2026-10-07 (RPC `register_plan_payment`
  confirmada no catálogo e `subscription_payments` na publicação realtime) — **falta a
  configuração e o deploy das funções**:
  ```sql
  insert into private.platform_secrets (id, mp_access_token, mp_webhook_secret)
  values (true, 'APP_USR-...', 'secreta-do-webhook')
  on conflict (id) do update set mp_access_token = excluded.mp_access_token,
                                  mp_webhook_secret = excluded.mp_webhook_secret;
  ```
  e o deploy das duas funções novas (o card **Assinatura** em Configurações → Conta já
  existe no front; sem isto ele responde "ainda em homologação"):
  ```bash
  supabase functions deploy plans-checkout        # MANTER verify-jwt (só o painel chama)
  supabase functions deploy plans-webhook --no-verify-jwt
  ```
  Registrar `https://<ref>.supabase.co/functions/v1/plans-webhook` no painel do MP (tema
  **Assinaturas**) — sem ele a ativação automática não chega; a religação manual continua
  pelo botão "Já fiz o pagamento". Cadastrar o domínio do site como domínio de retorno.
  **(2026-10-18)** O checkout virou **plano hospedado** (adiamento §8 da spec da
  reconciliação): `plans-checkout` cria um `preapproval_plan` POR RESTAURANTE
  (`external_reference` = restaurantId) e redireciona ao `init_point` do plano. O
  `back_url` do plano não aceita localhost — quando o domínio de produção existir, rodar
  `PUT /preapproval_plan/{id}` nos planos criados (ou apagar os planos no painel do MP e
  deixar o checkout recriar com o domínio novo).
  **Re-deploy do `plans-checkout`** também quando a regra de `backUrl` mudar
  (`_shared/backurl.ts`): o dev ganhou exceção de `http://localhost`, produção
  continua só-HTTPS no `/planos` (spec da reconciliação §7) — verify-jwt mantido.
- [ ] **`supabase/functions/plans-verify/index.ts` publicada** — reconciliação sob demanda
  (spec 2026-10-17): o gate/banner/Settings consultam o MP quando o webhook não chegou.
  ```bash
  supabase functions deploy plans-verify   # MANTER verify-jwt (só o painel/landing logados chamam)
  ```
  Sem esta função o botão "Verificar pagamento" responde 404 ("ainda não foi publicada").
- [ ] **Confirmar `.env` de produção** na Vercel: `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` (nunca `service_role`).

### 🟡 Estrutura

- [x] **Favicon / ícone de aba** — resolvido: `public/favicon.ico` (16/32/48/64 px, gerado a partir de `public/images/logo.webp`) com `<link rel="icon">` no `index.html`.
- [x] **Imagem social (`og:image`)** — resolvido: `public/images/og-cardapio.png` (1200×630, 31 KB) + `openGraph.image` em `.figma/make/site.json`. `vite.config.ts` prefixa com a env `SITE_URL` quando ela existe, porque WhatsApp/LinkedIn/Twitter ignoram caminho relativo — criar `SITE_URL=https://<dominio>` na Vercel junto com as envs do Supabase.
- [ ] **Domínio próprio** + certificado (Vercel já emite TLS).
- [x] **Repositório Git** — fechado em 2026-10-07 (`git init` + commit inicial `f272f43`; `.gitignore` ganhou `supabase/.temp/`).
- [x] **CI** — fechada em 2026-10-07: `.github/workflows/ci.yml` roda `pnpm typecheck` + `oxfmt --check` + `pnpm build` em push/PR (falta só o push para o GitHub ativar).

### 🟢 Produto

- [ ] **Pagamentos/assinatura (SaaS)** — o checkout das mesas saiu no S10 (Pix estático/dinâmico, caixa, PWA e Mercado Pago); **falta gateway para a assinatura dos planos** (R$ 49,90 / R$ 89,90 ainda são texto na landing — ver roadmap T7).
- [ ] **Notificação de pedido pronto** — o link de WhatsApp em `src/Operations.tsx:272` é gerado, mas precisa de WhatsApp Business API para envio automático.
- [x] **Impressora térmica / comanda** — a comanda de preparo sai em duas camadas: diálogo do navegador (`window.print()` com layout 58/80mm, qualquer SO) e ESC/POS direto via WebUSB/Web Serial em Chrome/Edge desktop, com impressão automática de pedido novo no KDS. Falta fora do escopo: cupom de fechamento no Caixa e impressão por rede (porta 9100).
- [ ] **LGPD**: Termos e Privacidade são textos de demonstração; precisam de revisão jurídica.
- [ ] **Testes** — nenhum existente.
- [ ] **Imagens dos produtos** — são de demonstração (`public/images/`); produção precisa de upload/Storage.

---

## 5. Decisões tomadas nesta rodada

| Item | Decisão |
|---|---|
| Hospedagem | Vercel |
| Wordmark | `QR Mesa` + `Cardápio` destacado |
| Logo | Painel + site + favicon (`/favicon.ico`), sem impressão |
| Restaurante demo | Mantido "Casa do Pátio" |
| Idioma | `pt-BR` |
| Indexação | Liberada (`robots.index: true`) |

---

## 6. Decisões tomadas na migração Supabase

| Item | Decisão |
|---|---|
| Escopo | Multi-tenant desde já + Supabase Auth completo |
| SQL | Manual no Dashboard SQL Editor (`supabase/01_schema.sql`), sem CLI; arquivo re-run seguro |
| Seed demo | Descartado — demo fica estático no front (`/cardapio/casa-do-patio`, `/mesa/:n`) |
| Env | Só `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` (chaves públicas) |
| Super admin | Claim `app_metadata.role = 'super_admin'` (promovido via SQL no dashboard) |
| Perfis de acesso | dono/gerente (tudo), cozinha (KDS), caixa (caixa) |
| Histórico | Pedidos/bills sem DELETE; pagamento vira status `paid` + registro em `bills` |
| QR real | `${origin}/cardapio/${slug}/mesa/${n}` |
| Formatter | oxfmt `0.2.0` → `0.71.0` (a antiga corrompia literais de tipo) |
| View pública | `restaurants_public` expõe `status in ('ativo', 'teste')` — trial precisa de cardápio/QR funcionando; `inadimplente` fica oculto |
| Schema `private` | Criado no topo do SQL (antes das funções) — sem isso o re-run do zero falhava em `private.handle_new_user()` |
| FK de mesa | `orders.table_id` e `bills.table_id` = `on delete restrict` — histórico nunca some ao apagar mesa; mesa aposentada = `active = false` (amigável em `syncTables`) |
| Inserção de pedido | Exige mesa do mesmo restaurante **e** ativa (para anon e logado) — fecha o bypass de apontar mesa de outro tenant |
| Equipe | `members_select` lê dono/gerente; escrita só dono; Manager oculta alterações para não-dono (`canManageTeam`) |
| Múltiplos tenants | `fetchMembership` prefere o restaurante **dono** da conta (evita entrar no restaurante errado) |
| S8 — PIN da mesa | Enforcement no **banco** (RPC `private.create_order`), não só na UI; PIN de 4 dígitos em texto puro na tabela `table_pins`, sem policy de select para anon e **fora** da publication de realtime |
| S8 — RPCs em `private` | Funções moram no schema `private` para não virarem API pública de leitura; exige **expor `private` em Settings → API → Exposed schemas** (passo manual) |
| S8 — Revogação de insert | `revoke insert` de `orders`/`order_items`/`order_item_extras` para `anon` e `authenticated` — fecha o furo de qualquer conta autenticada inserir pedido em qualquer restaurante |
| S8 — Ordem de deploy | Front → expor schema `private` → migração `11`, nessa ordem. O fallback (RPC inexistente → 3 inserts) só cobre o **banco velho**; depois da `11` o insert está revogado, então `private` fora do expose = QR sem conseguir pedir |
| S8 — PIN no aparelho | Guardado em **`sessionStorage`** (`mesa-pin-<restaurante>-<mesa>`), não `localStorage`: a chave é por aba, então a aba anônima do teste cai na tela de PIN como um celular novo cairia e fechar o navegador limpa o código |
| S8 — Gate antes de identificar | Prioridade da tela no QR: fecho da comanda → **gate de PIN** → identificação → cardápio. Abrir a comanda é ação de mesa, e a aba anônima de teste precisa ver o PIN antes de pedir nome |
| S8 — Fecho por pessoa | `closeBill(scope: "pessoa")` **não** libera a sessão da mesa — só o fecho da conta inteira (`scope: "mesa"`) chama `release_table_session` |
| S8 — Sandbox do demo | A rota `/mesa` ganha uma barra "Sandbox S8" (GPS obrigatório + simulação dentro/fora/sem permissão + limiar de valor). Motivo: o demo não tem painel/KDS (o KDS exige login), então a barra é o único jeito de exercitar a régua sem banco |
| S8 — Demo sem KDS | O pedido do demo grava `requiresConfirmation`/`confirmationReason`/`gpsUnverified` em TS (`assessOrderRisk`, a mesma conta da RPC), mas ninguém os exibe — segue o precedente do S7: pedidos do QR demo não aparecem no KDS |
| S9 — Relógio no banco | `restaurant_tables.session_expires_at` (15 min) + `session_close_reason` (`idle`/`self`/`manual`) — enforcement no banco (D24/D32), não timer só no front; o aparelho lê `expires_at` e subtrai `IDLE_WARNING_MS` (5 min) |
| S9 — Modal bloqueante | Aviso em `role="alertdialog"` sem sair por clique no fundo (D28): "Continuar" soma +15 min do clique, "Encerrar agora" fecha na hora e o 0:00 chama `end_table_session` de 15 em 15 s (o aparelho é o fallback do `pg_cron`, D30) |
| S9 — Kick level-based | O kick dispara com a sessão **existente e inativa** (não na borda active→inactive nem dependendo de `gateOff`): limpa PIN + nome (menos `guest.billClosed`, D34), mantém carrinho e pedidos, avisa por 6 s — e a grace de 5 s pós-`open` + `menu.reload()` evitaria apagar o PIN recém-gerado |
| S9 — PIN com identidade | A chave `mesa-pin-*` virou JSON `{pin, openedAt}`: `openedAt` divergente do canal significa PIN de outra sessão e o código sai (valor puro do S8 é aceito como `openedAt: null`, sem comparação) |
| S9 — Ordem de deploy | **Migração `12` → toggle das 2 RPCs → pg_cron → front**, invertida em relação ao S8: sem as colunas novas o `fetchTables` cai no fallback e desliga o gate |
