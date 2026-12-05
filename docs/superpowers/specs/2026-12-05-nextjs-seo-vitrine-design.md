# SEO técnico e migração Next.js da vitrine — Design

**Data:** 2026-12-05  
**Status:** aprovado para planejamento  
**Escopo desta entrega:** Fase 1 — vitrine pública e SEO  
**Destino final:** aplicação inteira em Next.js App Router

## 1. Resumo

O QR Mesa Cardápio é uma SPA React/Vite que hoje gera título, descrição e canonical por rota depois que o JavaScript roda. O conteúdo público dos restaurantes (preço, disponibilidade, endereço e horário) também depende de busca no cliente. Os rich results, o sitemap de restaurantes e o feed do Merchant Center não existem.

A solução é migrar a aplicação, por fases, para Next.js App Router e entregar primeiro a vitrine pública renderizada no servidor. Nesta fase, a landing, os planos e os cardápios públicos passam a produzir HTML indexável na primeira resposta, com metadados, Open Graph, dados estruturados e feed de produtos coerentes com o conteúdo visível.

A migração completa da aplicação será feita por fases. O painel privado permanece na SPA legada até que seus módulos sejam portados e validados no Next.js. Nenhuma rota pública existente muda de URL.

## 2. Objetivos e não objetivos

### Objetivos

- Migrar landing, planos, autenticação (cadastro, login e recuperação de senha), páginas legais, páginas públicas de restaurantes e páginas públicas de produto para Next.js App Router.
- Gerar no servidor títulos, descrições, canonical, Open Graph, Twitter Cards e JSON-LD.
- Gerar `robots.txt` e `sitemap.xml` com URLs absolutas e apenas rotas indexáveis.
- Expor preço e disponibilidade de produtos em `Product` + `Offer`.
- Expor dados locais verificáveis em `Restaurant`/`LocalBusiness`.
- Gerar um feed XML para o Google Merchant Center.
- Preservar as URLs atuais e a integração existente com Supabase.
- Preparar a arquitetura para a migração posterior do painel ao Next.js.

### Não objetivos da Fase 1

- Migrar o painel operacional (`/app/*`) e o super-admin.
- Reescrever as Edge Functions do Supabase ou Mercado Pago.
- Criar avaliações, notas ou FAQs fictícias.
- Inventar coordenadas, categorias de cuisine, horários estruturados ou telefones ausentes.
- Concluir a configuração externa do Google Search Console e do Merchant Center; os artefatos técnicos serão gerados, mas as contas e credenciais pertencem ao operador do site.

## 3. Diagnóstico da base atual

### Pontos fortes

- `.figma/make/site.json` já define `lang="pt-BR"`, título, descrição e imagem social de 1200×630.
- `src/lib/seo.ts` já possui títulos e descrições por rota, canonical sem query string e `noindex` para mesa/404.
- O plugin de `vite.config.ts` já gera `robots.txt` e um sitemap básico quando `SITE_URL` existe.
- A imagem `public/images/og-cardapio.png` está no tamanho recomendado para Open Graph.
- O banco já expõe `restaurants_public` e produtos públicos via RLS.

### Lacunas

- A resposta inicial não contém o conteúdo principal dos restaurantes; o Google depende da execução da SPA.
- Não existe JSON-LD.
- O sitemap contém apenas seis rotas fixas da plataforma e não contém os restaurantes publicados.
- `robots.txt` permite todas as rotas, inclusive painel, autenticação e rotas de mesa.
- O canonical e a imagem social do build só ficam absolutos quando `SITE_URL` está configurada.
- Não existe `lastmod` real para restaurantes e produtos.
- Não existe feed para o Google Merchant Center.
- A rota de restaurante depende de dados carregados no cliente e não tem uma página de produto individual.

## 4. Arquitetura e fases

### 4.1 Fase 1 — Vitrine e SEO

Implementada nesta entrega:

- landing `/`;
- planos `/planos`;
- cadastro `/cadastro`, login `/login`, recuperação `/esqueci-senha` e redefinição `/redefinir-senha`;
- páginas legais `/termos` e `/privacidade`;
- páginas públicas de restaurante `/<slug>`;
- páginas públicas de produto `/<slug>/produto/<product-id>`;
- `robots.txt`, `sitemap.xml`, Open Graph, JSON-LD e Merchant Center;
- fundação de sessão e cliente Supabase SSR.

As rotas de pedido por mesa continuam na SPA legada durante a Fase 1 e permanecem `noindex`.

### 4.2 Fase 2 — Autenticação e shell do painel

- Sessão Supabase via `@supabase/ssr`.
- Layout autenticado de `/app/*`.
- Guards por função (`dono`, `gerente`, `cozinha`, `caixa`).
- Rotas do super-admin.
- Migração da navegação e dos componentes compartilhados.

### 4.3 Fase 3 — Operação

- Cardápio e Menu Studio.
- QR Studio e impressão.
- KDS/cozinha.
- Caixa, mesas, fechamentos e financeiro.
- Notificações, configurações, assinatura e checkout.

### 4.4 Fase 4 — Super-admin e consolidação

- Migração das rotas restantes.
- Testes de paridade com os fluxos críticos.
- Remoção da SPA Vite, do plugin de head legado e das dependências exclusivas do Vite.

### 4.5 Estrutura transitória

O Next.js passa a ser a aplicação na raiz. A SPA atual permanece em `src/` como legado até a Fase 4, evitando um big bang. O novo código fica em:

- `app/`: rotas, layouts, metadata, sitemap, robots e route handlers;
- `components/`: componentes Server/Client do Next.js;
- `lib/server/`: acesso Supabase no servidor e consultas públicas;
- `lib/seo/`: metadados, JSON-LD, feed e utilitários canônicos;
- `supabase/`: migrações e testes pgTAP.

Componentes legados serão extraídos para `components/` no momento da portagem, sem duplicar lógica de negócio.

## 5. Configuração e origem canônica

A origem canônica será resolvida por uma única função `getSiteUrl()`:

1. `SITE_URL`, quando definido;
2. `VERCEL_PROJECT_PRODUCTION_URL`, quando definido;
3. `VERCEL_URL`, quando definido;
4. `http://localhost:3000` apenas em desenvolvimento.

Em produção sem `SITE_URL`, o build emite aviso e usa o fallback da Vercel. Quando o domínio definitivo for criado, a configuração `SITE_URL=https://<dominio>` passa a ser a única alteração necessária. Nenhum outro arquivo duplicará o domínio por URL hardcoded.

Todas as URLs de canonical, Open Graph, sitemap, robots e feed serão absolutas e derivadas de `getSiteUrl()`.

## 6. Rotas, metadados e indexação

### 6.1 Landing

- `title`: mensagem principal + benefício + marca, entre 50 e 60 caracteres.
- `description`: proposta de valor e chamada para ação, entre 140 e 160 caracteres.
- Canonical: `/`.
- `og:type`: `website`.
- JSON-LD: `Organization` e `SoftwareApplication`.

### 6.2 Planos

- `title` e `description` próprios, com os preços reais de R$ 49,90 e R$ 89,90/mês.
- Canonical: `/planos`.
- JSON-LD: `SoftwareApplication` com os dois `Offer`, `BreadcrumbList` e preço/visibilidade coerentes com os cards renderizados.

### 6.3 Cadastro e login

- Metadados próprios, sem canonical para login.
- Cadastro pode ser indexável; login será `noindex, follow`.
- Formulários e estados interativos serão Client Components dentro de Server Components wrappers.

### 6.4 Restaurante `/<slug>`

- `title`: nome do restaurante + cardápio + cidade quando disponível + marca.
- `description`: cidade, tipo de offerings e chamada para consultar o cardápio.
- Canonical: `/<slug>`.
- `og:image`: banner ou logo absolutos do restaurante; fallback para a imagem social da plataforma.
- JSON-LD: `Restaurant`/`LocalBusiness` e os `Product` + `Offer` visíveis.
- Slug inexistente, restaurante não publicado e slug reservado devolvem a mesma página 404.

### 6.5 Produto `/<slug>/produto/<product-id>`

- Página SSR dedicada, criada para permitir rich result e link de feed específicos por item.
- `title`: nome do produto + restaurante + cidade quando disponível + marca.
- `description`: descrição real do produto, com preço e disponibilidade visíveis no corpo.
- Canonical: `/<slug>/produto/<product-id>`.
- JSON-LD: `Restaurant` + um `Product` com `Offer`, usando a mesma imagem, preço e estoque renderizados.
- O card do cardápio público terá link para a página do produto. O identificador do produto será estável e derivado do persistido, sem depender do texto de SEO.
- Produto inexistente, pausado ou pertencente a outro restaurante devolve 404.

### 6.6 Rotas privadas e de mesa

- `/app/*`, `/super-admin/*`, `/login` e rotas de mesa/QR recebem `noindex, nofollow`.
- `/app/`, `/super-admin/` e caminhos de API são bloqueados no `robots.txt`; `/login` e rotas de mesa permanecem rastreáveis para que o Google confirme o `noindex`.
- Rotas privadas e de mesa não entram no sitemap.
- Query strings nunca alteram canonical ou `og:url`.

## 7. robots.txt

`app/robots.ts` produzirá um arquivo com:

- `User-agent: *`;
- `Allow: /`;
- `Disallow` para `/app/`, `/super-admin/` e caminhos de API;
- `Sitemap:` com a URL absoluta de `/sitemap.xml`.

A regra será derivada da mesma lista de rotas reservadas usada pela aplicação para evitar divergência entre indexação e roteamento.

## 8. sitemap.xml

`app/sitemap.ts` produzirá, sob demanda, um sitemap com:

- rotas públicas indexáveis da plataforma: `/`, `/planos`, `/cadastro`, `/termos` e `/privacidade`;
- cada restaurante publicado, usando seu slug canônico;
- cada produto público, usando `/<slug>/produto/<product-id>`;
- `lastmod` real de restaurantes e produtos;
- `changefreq` e `priority` coerentes com o tipo de página.

Para oferecer `lastmod` confiável, a migração SQL adicionará `updated_at` a `restaurants` e `products`, com trigger que atualiza o valor a cada alteração. As rotas privadas, de autenticação e de mesa não entram no sitemap.

## 9. Dados estruturados

### 9.1 Landing e planos

A landing usará um grafo com:

- `Organization` para a marca;
- `SoftwareApplication` para o produto SaaS;
- `Offer` para cada plano realmente apresentado;
- `BreadcrumbList` em `/planos`.

### 9.2 Restaurante

O grafo do restaurante incluirá:

- `Restaurant`, também válido como `LocalBusiness`;
- `name`, `url`, `description`, `image` e `logo` quando disponíveis;
- `PostalAddress` com `streetAddress`, `addressLocality` e `addressCountry: "BR"`;
- `telephone` e `areaServed` somente quando houver cidade;
- `openingHours` apenas quando o texto real cadastrado existir.

Não serão emitidos `geo`, `priceRange`, `servesCuisine`, `openingHoursSpecification` ou `aggregateRating` sem dados correspondentes. `AggregateRating` só será incluído depois que houver avaliações reais, persistidas e visíveis na mesma página.

### 9.3 Produtos e disponibilidade

Cada produto renderizado no cardápio público pode gerar um `Product` com:

- `@id` estável por tenant e produto;
- `name`, `description`, `category` e `image`;
- `url` canônica da página pública do produto `/<slug>/produto/<product-id>`;
- `Offer` com `priceCurrency: "BRL"`, `price`, `availability` e `url`.

Mapeamento de disponibilidade:

- estoque igual a zero: `https://schema.org/OutOfStock`;
- produto disponível com estoque positivo ou sem controle: `https://schema.org/InStock`.

Produtos pausados ou fora da janela de venda não são renderizados e, por isso, não entram no JSON-LD. `AggregateRating` e `Review` não serão criados sem avaliações reais.

O HTML e o JSON-LD serão renderizados a partir do mesmo modelo de dados para impedir divergência entre preço mostrado e preço estruturado.

## 10. Feed do Google Merchant Center

A rota `app/merchant/products.xml` gerará um feed XML sob demanda com:

- `g:id` estável por tenant e produto;
- `g:title`, `g:description` e `g:link` apontando para a página pública do produto;
- `g:image_link` absoluta;
- `g:brand` com o nome do restaurante;
- `g:condition` com `new` para itens preparados para consumo;
- `g:availability` coerente com estoque;
- `g:price` com valor decimal e `BRL`;
- `g:item_group_id` com o identificador do restaurante.

Somente restaurantes publicados e produtos visíveis ao público entram no feed. Na Fase 1, o endpoint retorna todos os produtos elegíveis e opera dentro do limite usual de 100.000 itens por feed do Google. Se a base surpassar esse volume, a próxima versão separará o feed por restaurante. A documentação explicará como cadastrar o feed no Merchant Center, configurar o domínio e solicitar revisão.

## 11. Fluxo de dados e cache

1. A rota Next.js resolve a origem canônica.
2. O cliente Supabase SSR busca restaurante, categorias e produtos no servidor.
3. A mesma consulta monta o HTML visível, os metadados e o JSON-LD.
4. Leituras públicas serão cacheadas com revalidação curta para reduzir latência e carga no banco.
5. Alterações de cardápio, preço, estoque, identidade e publicação invalidarão as tags correspondentes.
6. O cache nunca exporá dados de autenticação ou privados em rotas públicas.

## 12. Banco de dados

A migração `supabase/24_seo_vitrine.sql` irá:

- adicionar `updated_at timestamptz` a `restaurants` e `products`;
- criar trigger genérica para manter `updated_at`;
- expor `updated_at` e os dados públicos necessários ao sitemap e ao feed por uma view ou RPC pública com somente leitura;
- conceder `select` apenas à role `anon`;
- manter RLS e isolamento multi-tenant inalterados.

Os testes pgTAP verificarão:

- existência e atualização automática de `updated_at`;
- leitura pública dos dados de sitemap/feed;
- ausência de dados sensíveis na exposição;
- manutenção das policies existentes de restaurantes e produtos.

## 13. Erros, segurança e acessibilidade

- Restaurante inexistente, não publicado e slug reservado têm a mesma resposta 404.
- Falha de banco resulta em página de erro sem JSON-LD parcial ou dados inventados.
- Erros de Supabase não são expostos ao visitante.
- Todo conteúdo principal existe no HTML inicial do servidor.
- Há exatamente um `h1` por página pública.
- Imagens têm `alt` descritivo, largura/altura quando conhecido e `loading="lazy"` abaixo da dobra.
- A imagem Open Graph permanece em 1200×630.
- O JSON-LD passa por `JSON.parse` em teste e validação de schema antes do deploy.

## 14. Testes

### Unitários

- resolução determinística de `getSiteUrl()`;
- títulos e descrições por rota dentro dos limites definidos;
- canonical e `og:url` sem query string;
- robots com bloqueios e sitemap absoluto;
- sitemap com somente rotas públicas, incluindo restaurantes e produtos públicos;
- mapeamento de estoque para `InStock`/`OutOfStock`;
- construção do `Product`, `Offer`, `Restaurant`, `SoftwareApplication` e `BreadcrumbList`;
- ausência de `AggregateRating` sem avaliações;
- XML do Merchant Center com campos obrigatórios e escape correto.

### Integração

- renderização de `/<slug>` e `/<slug>/produto/<product-id>` com cardápio real ou fixture equivalente;
- paridade entre o preço exibido e o preço do JSON-LD;
- paridade entre o badge de esgotado e `OutOfStock`;
- resposta 404 equivalente para slug inexistente, não publicado e reservado.

### Comandos obrigatórios

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm test:db
pnpm format
```

## 15. Rollout

1. Instalar Next.js, React DOM compatível, `@supabase/ssr` e os scripts de App Router.
2. Configurar `SITE_URL` ou fallback Vercel.
3. Implantar landing, planos, autenticação e páginas legais.
4. Implantar as rotas SSR `/<slug>` e `/<slug>/produto/<product-id>`.
5. Aplicar a migração `24_seo_vitrine.sql` no banco.
6. Implantar robots, sitemap, JSON-LD e feed.
7. Validar em ambiente de preview e produção.
8. Submeter `https://<dominio>/sitemap.xml` no Google Search Console.
9. Inspecionar `/`, `/planos` e cada cardápio publicado.
10. Validar rich results e feed no Merchant Center.

## 16. Critérios de aceite

- `/`, `/planos`, `/cadastro`, `/termos`, `/privacidade` e cardápios publicados retornam conteúdo principal no HTML inicial.
- Cada rota indexável possui title, description, canonical e Open Graph únicos e absolutos.
- `robots.txt` bloqueia rotas privadas e aponta para o sitemap absoluto.
- `sitemap.xml` contém a plataforma, todos os restaurantes publicados e seus produtos públicos, sem rotas privadas ou de mesa.
- `/<slug>` emite JSON-LD válido de `Restaurant` + `Product`/`Offer`, usando somente dados visíveis.
- `/<slug>/produto/<product-id>` renderiza preço e estoque no HTML inicial e emite um `Product`/`Offer` específico e canônico.
- A landing e `/planos` emitem JSON-LD válido de `SoftwareApplication`/`Offer`.
- Preço, moeda e disponibilidade no JSON-LD correspondem ao cardápio visível.
- Não existe `AggregateRating`, review ou FAQ fictício.
- `/merchant/products.xml` é XML válido e contém apenas produtos públicos.
- `SITE_URL` ausente gera fallback da Vercel e aviso, sem URLs relativas no output final.
- Typecheck, testes, build e suíte pgTAP passam.
- A documentação lista os passos do Search Console e Merchant Center.

## 17. Riscos e mitigações

- **Migração de grande escopo:** mitigada por fases e paridade por módulo.
- **Duplicidade durante a transição:** canônicos, `noindex` e regras de robots serão explícitos; rotas idênticas não serão servidas simultaneamente pelo Next.js e pela SPA.
- **SSR com dados desatualizados:** revalidação curta e invalidação após escrita.
- **Dependência do domínio final:** `SITE_URL` centralizado, com fallback Vercel.
- **Dados estruturados divergentes:** JSON-LD e HTML derivam do mesmo modelo.
- **Schema penalty:** não emitir nota, avaliação, FAQ, preço ou estoque sem dado real.
- **Carga do sitemap/feed:** consultas públicas cacheadas; o feed único comporta até 100.000 itens e será separado por restaurante se esse volume for ultrapassado.
