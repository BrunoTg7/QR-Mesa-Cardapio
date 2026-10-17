# Relatório técnico do sistema QR Mesa Cardápio — para revisão externa

> **Como usar este documento:** ele é autocontido. Cole em outra IA junto com a
> pergunta que você quiser. Descreve o sistema, as decisões, o estado atual e as
> dúvidas em aberto. Não precisa de acesso ao código.

---

## 1. O que é o produto

**SaaS de cardápio digital por QR Code para restaurantes.** O dono cadastra o
restaurante, monta o cardápio e imprime um QR por mesa. O cliente escaneia, vê o
cardápio, monta o pedido e manda direto para a cozinha (KDS). O caixa fecha a
conta e o cliente pode pagar por Pix.

**Modelo de receita:** assinatura mensal — plano **Básico R$ 49,90** (até 15 mesas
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
| Pagamentos | Mercado Pago (Pix + Checkout Pro / Preapproval) |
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
que usa `src/data.ts` + `localStorage`, sem tocar o banco — é o "produto andando"
para quem ainda não cadastrou.

---

## 3. Fluxos principais (como funciona hoje)

1. **Cadastro** → `/cadastro` cria conta + restaurante + dono + mesas padrão via
   trigger `on_auth_user_created` (7 dias de trial gravados por ele).
2. **Pedido do cliente** → o QR abre `/cardapio/:slug/mesa/:n`; o cliente monta o
   pedido e o envia por uma única RPC `private.create_order` (o INSERT direto em
   `orders` foi revogado de propósito — ver §5).
3. **Cozinha (KDS)** → recebe em tempo real, atualiza status (`preparing`/`ready`).
   Quando fica ociosa por 15 min, um job no `pg_cron` fecha a mesa sozinho.
4. **Caixa** → monta a conta (`bills`), aplica taxa/desconto/gorjeta/cupom e
   registra o pagamento. Pix estático é gerado **localmente** (payload EMV/BRCODE
   montado no front, sem gateway).
5. **Assinatura** → o dono clica "Assinar" em Configurações → Conta; uma edge
   function cria uma preapproval no Mercado Pago e devolve a URL do checkout
   hospedado. O webhook atualiza `restaurants.status` → o gate reage.

---

## 4. Estado atual (verificado em 2026-10)

**Banco: 100% aplicado.** Migrações `01`…`15` rodadas e conferidas via script de
diagnóstico somente-leitura (`supabase/diagnostico_producao.sql`): schema, RLS,
RPCs com grants corretos por papel, storage `assets`, `pg_cron` ativo, publicação
realtime completa e super admin promovido.

**Código: pronto e com pipeline verde.** 8 commits; CI (GitHub Actions) roda
`typecheck` → `test` → `format` → `build`. **69 testes em 7 arquivos** cobrindo a
lógica que quebra em silêncio: assinatura (matriz de estados + trial), janelas de
venda, **Pix (CRC16/CCITT-FALSE do BR Code)**, segurança (haversine/GPS + régua
de risco), tema (normalize + contraste), monitoria (silêncio sem DSN) e o
componente do gate de assinatura.

**LGPD:** `/termos` e `/privacidade` reescritos para o sistema real (papel do
controlador = restaurante, operador = plataforma, dados coletados, base legal,
operadores Supabase/Mercado Pago, direitos do titular). Pendente revisão jurídica.

**O que ainda NÃO foi feito** (tudo depende de credenciais do dono, não de código):
- Deploy do front na Vercel + domínio próprio.
- Re-deploy de `pix-charge` e `payments-webhook` com `--no-verify-jwt` (hoje eles
  são recusados pelo gateway por falta de JWT — Pix dinâmico e webhook estão inoperantes).
- Publicar `plans-checkout` (mantendo verify-jwt) e `plans-webhook` (no-verify-jwt).
- Preencher `private.payment_secrets` e `private.platform_secrets` + registrar os
  webhooks no painel do Mercado Pago.
- Push para o GitHub.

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
- **Pix estático é gerado localmente** (payload EMV montado no front) — não depende
  de gateway para o caso básico. Pix dinâmico (com valor e conciliação automática)
  é o que depende do Mercado Pago.
- **Edge functions de pagamento/cobrança usam `--no-verify-jwt`.** O callback do
  gateway não traz JWT de usuário; a autorização é feita por dentro (chave de API
  conferida na função).
- **`VITE_SENTRY_DSN` é opcional e o SDK carrega por import dinâmico** — sem a env,
  o Sentry não entra no bundle (mediu-se +441 kB apenas quando configurado).
- **Impressão em rede (porta 9100) foi descartada** e **automação de WhatsApp foi
  adiada**: ambas exigiriam software instalado na loja ou conta Meta verificada —
  incompatíveis com o "só escanear o QR".

---

## 6. Limitações e pontos que eu (quem escreveu) considero os mais frágeis

Estes são os lugares onde eu pediria uma segunda opinião:

1. **Sem testes de integração/E2E.** Só unitários. O fluxo pedido→cozinha→caixa→Pix
   não tem automatização; é validado manualmente a cada mudança.
2. **`subscription.ts` é a fonte da verdade da ativação, mas só tem teste unitário.**
   O gate que bloqueia o cliente (estado `suspenso`) não tem teste de componente
   cobrindo a transição real vinda do banco.
3. **Concorrência no fecho de conta.** Duas pessoas no caixa fechando a mesma mesa
   ao mesmo tempo — a proteção é a RPC + constraints do banco, mas não testei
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

---

## 8. Contexto de ambiente (para calibrar a resposta)

- Projeto solo, sem equipe — manutenção precisa ser barata.
- Alvo: restaurantes pequenos, dono não-técnico, celular do cliente é o gargalo de
  performance.
- O deploy real ainda **não** aconteceu; nada disso está servindo tráfego de
  produção hoje.
