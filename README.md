<p align="center">
  <img src="public/images/logo.webp" alt="QR Mesa Cardápio" width="120" />
</p>

<h1 align="center">QR Mesa Cardápio</h1>

<p align="center">
  SaaS de <b>cardápio digital por QR Code</b> para restaurantes:<br />
  cardápio público, pedidos direto da mesa, comanda, caixa e gestão em tempo real.
</p>

<p align="center">
  <a href="https://github.com/BrunoTg7/QR-Mesa-Cardapio/actions/workflows/ci.yml">
    <img src="https://github.com/BrunoTg7/QR-Mesa-Cardapio/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
</p>

## O que é

- **Cardápio público** na raiz do domínio (`/restaurante`) com tema, horários e identidade de cada loja; QR Code de mesa com pedido direto para a cozinha.
- **Painel** (`/app`): cardápio e estoque, comanda/POS, impressão ESC/POS, cross-sell, NPS, impressão de QR Codes e super admin.
- **Assinatura SaaS** com 7 dias de teste: planos na landing `/planos`, checkout **hospedado** (redirect do Mercado Pago) e **transparente** (modal de cartão no próprio site + Pix/boleto via redirect).
- **Segurança**: RLS por loja, segredo por mesa no QR, sessão/ociosidade, modo consulta para equipe.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Front | React 19 + TypeScript + Vite 8 + Tailwind CSS v4 |
| Backend | Supabase (Postgres + RLS + Edge Functions em Deno) |
| Pagamentos | Mercado Pago (planos, webhook, checkout transparente) |
| Hospedagem | Vercel + GitHub Actions (CI) |
| Testes | Vitest + Testing Library (**150 testes**) |

## Rodar local

```bash
pnpm install
# .env com VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (nunca service_role)
pnpm dev                 # http://localhost:8443
```

| Script | O que faz |
| --- | --- |
| `pnpm dev` | dev server (porta 8443) |
| `pnpm build` | build de produção (`dist/`) |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | suíte Vitest |
| `pnpm format` | oxfmt em `src/`, vite, vitest e html |

## Estrutura

```
src/                  app React (landing pública, painel, cardápio)
src/lib/              regras de negócio (backend, assinatura, seo…)
supabase/functions/   edge functions (pagamentos, planos, admin)
supabase/*.sql        migrations numeradas
docs/superpowers/     specs (design) e plans (implementação) por feature
.github/workflows/    CI (typecheck + testes + format + build)
PUBLICACAO.md         checklist de publicação (Vercel, Supabase, SEO)
AGENTS.md             contexto do projeto para agentes de código
```

## Documentação

- **[`PUBLICACAO.md`](PUBLICACAO.md)** — como publicar: Vercel, envs, Supabase, webhook do MP e indexação (Search Console + sitemap).
- **`docs/superpowers/specs/`** — specs de design por feature (assinhatura, QR, pagamentos…).
- **`docs/superpowers/plans/`** — planos de implementação das features.

## Segredos

Nenhuma credencial fica no front ou no `.env` do repositório: access token e
public key do Mercado Pago moram em `private.platform_secrets` (banco) e são
entregues pelas edge functions com `verify-jwt` ligado. O `.env.example` lista
as únicas variáveis públicas esperadas.
