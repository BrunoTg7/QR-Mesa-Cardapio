# Relatório técnico do sistema QR Mesa Cardápio - para revisão externa

> **Como usar este documento:** ele é autocontido. Cole em outra IA junto com a
> pergunta que você quiser. Descreve o sistema, as decisões, o estado atual e as
> dúvidas em aberto. Não precisa de acesso ao código.

---

## 1. O que é o produto

**SaaS de cardápio digital por QR Code para restaurantes.** O dono cadastra o
restaurante, monta o cardápio e imprime um QR por mesa. O cliente escaneia, vê o
cardápio, monta o pedido e manda direto para a cozinha (KDS). O caixa fecha a
conta e o cliente pode pagar por Pix.

**Modelo de receita:** assinatura mensal - plano **Básico R$ 49,90** (até 15 mesas
ativas) e **Profissional R$ 89,90** (ilimitado). Trial de 7 dias sem cartão.

**Papel por usuário:** dono (tudo), gerente (tudo menos assinatura/conta), cozinha
(só KDS), caixa (só caixa/pagamentos). Mais um super admin da plataforma em
`/admin/login`.

---

## 2. Stack e arquitetura

| Camada | Tecnologia |
|---|---|
| Front | React 19 + TypeScript 5.7 + Vite 8 + Tailwind CSS v4 |
| Backend/BaaS | Supabase (Postgres + Auth + Realtime + Storage + Edge Functions em Deno) |
| Pagamentos | Mercado Pago (Pix + Checkout Pro / Preapproval + checkout transparente na landing) |
| Deploy | Vercel (front) + Supabase (functions/banco) |
| Monitoria | Sentry (opcional, via env `VITE_SENTRY_DSN`) |
| Testes | Vitest + testing-library (jsdom) |

**Arquitetura de dados:** multi-tenant. Todo dado carrega `restaurant_id` e o
isolamento é feito por **RLS (Row Level Security)** no Postgres, não no front. As
páginas públicas (`/cardapio/:slug`, `/mesa/:n`) leem via uma view
`restaurants_public` e RPCs `security definer` no schema `private`.

**Realtime:** cozinha/caixa/PWA assinam `orders`, `bills`, `payment_transactions`
e `subscription_payments` via Supabase Realtime.

**Modo demo:** existe um restaurante de demonstração estático (`/cardapio/casa-do-patio`)
que usa `src/data.ts` + `localStorage`, sem tocar o banco - é o "produto andando"
para quem ainda não cadastrou.

---

## 3. Fluxos principais (como funciona hoje)

1. **Cadastro** → `/cadastro` cria conta + restaurante + dono + mesas padrão via
   trigger `on_auth_user_created` (7 dias de trial gravados por ele).
2. **Pedido do cliente** → o QR abre `/cardapio/:slug/mesa/:n`; o cliente monta o
   pedido e o envia por uma única RPC `private.create_order` (o INSERT direto em
   `orders` foi revogado de propósito - ver §5).
3. **Cozinha (KDS)** → recebe em tempo real, atualiza status (`preparing`/`ready`).
   Quando fica ociosa por 15 min, um job no `pg_cron` fecha a mesa sozinho.
4. **Caixa** → monta a conta (`bills`), aplica taxa/desconto/gorjeta/cupom e
   registra o pagamento. Pix estático é gerado **localmente** (payload EMV/BRCODE
   montado no front, sem gateway).
5. **Assinatura** → o dono clica "Assinar" (na landing `/planos` ou em
   Configurações → Conta). Na **landing** abre um **modal com checkout
   transparente**: cartão 100% no próprio site via SDK do MP (1x, token →
   `plans-subscribe` → preapproval `authorized` → RPC ativa na hora) ou
   Pix/boleto por redirect ao checkout hospedado. No **painel** (banner e
   Settings) segue o redirect hospedado direto. Webhook e reconciliação
   (`plans-verify`) atualizam `restaurants.status` → o gate reage. O cadastro
   começa com 7 dias de trial sem cartão.

---

## 4. Estado atual (verificado em 2026-10-26)

**Banco: migrações 01…16 aplicadas** (schema, RLS, RPCs por papel, storage
`assets`, `pg_cron`, publicação realtime e super admin - conferido por script
somente-leitura). **A 17 (chave pública do MP) está criada no repo e pendente
de aplicar.**

**Código: ~30 commits e pipeline verde.** O CI (GitHub Actions) roda
`typecheck` → `test` → `format` → `build`; **150 testes** cobrem assinatura
(matriz de estados + trial), Pix (CRC16/CCITT-FALSE do BR Code), segurança
(haversine/GPS + régua de risco), tema, seo, **loader do SDK do MP**, **modal
de checkout transparente** e o gate de assinatura. Repo no GitHub
(`BrunoTg7/QR-Mesa-Cardapio`, privado) com README, badge de CI e ~30 commits
pushados.

**Checkout transparente implementado** (modal na landing `/planos`): cartão
no próprio site, Pix/boleto no redirect hospedado e fallback hospedado se o
form não montar - **ainda não testado contra o ambiente TEST do MP** (depende
dos deploys abaixo). **SEO implementado**: meta por rota aplicada em JS,
`robots.txt` e `sitemap.xml` emitidos no build via plugin do `vite.config.ts`
(com `SITE_URL`), mesa do QR e 404 `noindex`. **LGPD**: `/termos` e
`/privacidade` no ar (revisão jurídica pendente).

**O que ainda NÃO foi feito** (depende de credenciais do dono, não de código):
- Aplicar a migração 17 e dar deploy de `plans-checkout` e `plans-subscribe`.
- Preencher `mp_public_key` (TEST) em `private.platform_secrets`.
- Publicar `pix-charge`, `payments-webhook` e `plans-webhook` com
  `--no-verify-jwt` e registrar os webhooks no painel do Mercado Pago.
- Deploy na Vercel (envs `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
  `SITE_URL`) + Search Console (sitemap/indexação).
- Troca para token do Mercado Pago de produção.

---

## 5. Decisões de design que foram tomadas de propósito

Registrar isto evita que a revisão aponte como "problema" algo que é intencional:

- **O INSERT direto em `orders`/`order_items` foi revogado.** Todo pedido passa
  pela RPC `private.create_order`. Isso centraliza validação antifraude (PIN da
  mesa, raio GPS, limite de valor alto) num lugar só.
- **Funções no schema `private`.** Nada de lógica de negócio exposta como tabela
  pública; as RPCs são a única porta de entrada com `security definer`.
- **`service_role` nunca aparece no front.** Só `VITE_SUPABASE_URL` +
  `VITE_SUPABASE_PUBLISHABLE_KEY`. Segredos ficam em tabelas `private` ilegíveis
  pela API.
- **Fail-open no gate de assinatura.** Se o status vier ambíguo (coluna ausente),
  o painel **abre** em vez de bloquear. Preferimos dar acesso indevido a travar um
  cliente legítimo na cara do cliente dele.
- **Pix estático é gerado localmente** (payload EMV montado no front) - não depende
  de gateway para o caso básico. Pix dinâmico (com valor e conciliação automática)
  é o que depende do Mercado Pago.
- **Edge functions de pagamento/cobrança usam `--no-verify-jwt`.** O callback do
  gateway não traz JWT de usuário; a autorização é feita por dentro (chave de API
  conferida na função).
- **`VITE_SENTRY_DSN` é opcional e o SDK carrega por import dinâmico** - sem a env,
  o Sentry não entra no bundle (mediu-se +441 kB apenas quando configurado).
- **Impressão em rede (porta 9100) foi descartada** e **automação de WhatsApp foi
  adiada**: ambas exigiriam software instalado na loja ou conta Meta verificada -
  incompatíveis com o "só escanear o QR".
- **Checkout transparente: RPC falhou → resposta `200 activated:false`.** O front
  cai no `verifySubscription` em vez de 500 - nunca reenviar o token de cartão,
  que é de uso único (evita uma 2ª assinatura com token queimado).
- **Modal só na landing** - banner do painel e Settings seguem o redirect
  hospedado (escopo aprovado); parcelas travadas em 1x (mensalidade não parcela).
- **SEO via JS + build** - meta por rota aplicada em runtime (o Google executa
  JS) e `robots.txt`/`sitemap.xml` nascem do `vite.config.ts` como fonte única;
  cardápio da mesa e 404 são `noindex`.

---

## 6. Limitações e pontos que eu (quem escreveu) considero os mais frágeis

Estes são os lugares onde eu pediria uma segunda opinião:

1. **Sem testes de integração/E2E.** Só unitários. O fluxo pedido→cozinha→caixa→Pix
   não tem automatização; é validado manualmente a cada mudança. O novo loop do
   checkout transparente (402 → retry → verify → fallback) também foi coberto
   só por teste unitário.
2. **`subscription.ts` é a fonte da verdade da ativação, mas só tem teste unitário.**
   O gate que bloqueia o cliente (estado `suspenso`) não tem teste de componente
   cobrindo a transição real vinda do banco.
3. **Concorrência no fecho de conta.** Duas pessoas no caixa fechando a mesma mesa
   ao mesmo tempo - a proteção é a RPC + constraints do banco, mas não testei
   cenário de corrida explicitamente.
4. **Webhook do Mercado Pago é idempotente por design**, mas não testei reenvio
   fora de ordem (ex.: `payment` chegando antes de `preapproval`).
5. **RLS é a única cerca de multi-tenant.** Um bug numa policy vaza dado entre
   restaurantes. As policies foram escritas com cuidado, mas não existe teste
   automatizado que rode cada policy com papéis diferentes.
6. **Custo do trial sem cartão.** 7 dias grátis sem bloqueio de cartão é alvo fácil
   de abuso (cadastro descartável).
7. **`pg_cron` fecha mesa ociosa, mas é best-effort.** Se a extensão cair ou o job
   sumir, mesas ficam abertas para sempre (há fallback no aparelho, mas depende dele).
8. **O cartão do checkout transparente ainda não rodou contra o ambiente TEST
   do Mercado Pago.** O caminho completo (token → preapproval → ativação) depende
   da migração 17, dos deploys e da `mp_public_key`, que estão pendentes; até lá
   o modal cai no fallback hospedado por design.

---

## 7. Dúvidas concretas para a IA revisora

Pode responder todas, ou só as que valerem:

1. **Segurança / multi-tenant:** dado o desenho (RLS + RPCs `security definer` no
   schema `private` + revogação de INSERT direto), existe algum buraco óbvio de
   autorização que eu não enxerguei? O schema `private` não estar no expose da Data
   API resolve ou cria outro risco?
2. **Antifraude do pedido:** PIN de 4 dígitos por mesa + raio GPS + limite de valor
   alto que força confirmação. É uma régua razoável para evitar pedido falso? Há
   furos fáceis (ex.: GPS spoofado)?
3. **Assinatura via Mercado Pago Preapproval:** o desenho (preapproval → `init_point`
   → webhook confirma → atualiza `status`) está sólido? O que falta para não
   depender do webhook (ex.: re-validar na abertura do painel)?
4. **Pix estático gerado no front:** riscos de alguém apontar o QR para outra chave
   ou alterar o valor? Vale migrar tudo para Pix dinâmico?
5. **Gate fail-open:** prefiro dar acesso a bloquear quando o estado é ambíguo.
   Para um SaaS que cobra assinatura, isso é aceitável ou é um rombo de receita?
6. **Trial sem cartão:** há alguma forma barata de reduzir abuso sem prejudicar a
   conversão?
7. **Arquitetura de dados:** a decisão de centralizar escrita em RPCs (e não em
   tabelas expostas) traz algum custo de manutenção/complexidade que valha a pena
   reconsiderar?
8. **Está pronto para colocar no ar?** Considerando que banco e código estão prontos
   e só falta deploy/credenciais, o que você bloquearia antes de aceitar o primeiro
   cliente pagante?
9. **Checkout transparente (novo):** o loop cartão → 402 (retry livre) →
   `activated:false` (verify até 1x) → verify não resolve (fase "falha", só
   fallback hospedado) está bem resolvido? Há risco de cobrança duplicada ou
   assinatura órfã no meio do caminho?
10. **Idempotência da ativação:** a mesma assinatura pode ser confirmada por três
    caminhos (RPC dentro do `plans-subscribe`, webhook do MP e `plans-verify` por
    busca). A chave `mp_preapproval_id` basta para garantir uma linha e uma
    ativação, mesmo com reenvio do webhook fora de ordem?
11. **SEO:** meta por rota aplicada em JS + sitemap com lista fixa de rotas
    (cardápios dinâmicos ficam de fora por enquanto) é suficiente para indexar a
    landing? O que mais você faria indexar, e há risco em confiar na execução de
    JS pelo Google?
12. **Negócio:** Básico R$ 49,90 (até 15 mesas) × Profissional R$ 89,90
    (ilimitado), trial de 7 dias sem cartão - precificação e limites fazem
    sentido para restaurantes pequenos? O que você mudaria na oferta?
13. **Produto/crescimento:** olhando os fluxos do §3, o que você adicionaria ou
    mudaria primeiro - feature, onboarding do restaurante, material de vendas?

---

## 8. Contexto de ambiente (para calibrar a resposta)

- Projeto solo, sem equipe - manutenção precisa ser barata.
- Alvo: restaurantes pequenos, dono não-técnico, celular do cliente é o gargalo de
  performance.
- O deploy real ainda **não** aconteceu; nada disso está servindo tráfego de
  produção hoje.
