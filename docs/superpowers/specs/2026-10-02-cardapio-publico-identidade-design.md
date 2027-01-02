# Página pública do restaurante + identificação do cliente

Data: 2026-10-02 · Status: aprovado pelo usuário

## Objetivo

Transformar `/cardapio/<slug>` na página inicial do restaurante (header da empresa, sobre,
horário, cardápio), remover a barra de abas da experiência do cliente, expor botões de
copiar/abrir o link público no painel e limitar a identificação da mesa a 4 horas.

## 1. Botão copiar/abrir link público no painel

- `Customer` ganha `publicUrl?: string`.
- No cabeçalho da página, junto ao chip da mesa, dois botões: **Copiar link**
  (clipboard + "Link copiado!" por 2,5s, com fallback `execCommand`) e **Abrir link**
  (`window.open(url, "_blank", "noopener")`).
- `App.tsx` repassa `${origin}/cardapio/${restaurant.slug}` só na seção `customer` do
  painel. No QR do cliente a prop não é passada → botões não aparecem.

## 2. Identificação na cor da marca

Tela de identificação usa verdes fixos. Passa a usar `accent` (`theme_color`, fallback
`#1e4433`) em: chip do ícone, eyebrow "BEM-VINDO À ...", botão "Entrar no Cardápio" e o
painel lateral direito. Label "FEITO COM CARINHO" vira `white/80` para funcionar sobre
qualquer cor.

## 3. `/cardapio/<slug>` como página da empresa

`PublicSite` detecta rota de restaurante real (slug ≠ demo `casa-do-patio`) e renderiza
`RestaurantPage` no lugar do layout SaaS. Nesse caso **não há footer** e o header é o da
empresa. Landing `/`, `/planos` e `/cardapio/casa-do-patio` mantêm header SaaS + footer.

`RestaurantPage` usa `usePublicMenu(slug)` uma única vez e renderiza:

1. **Header da empresa** - sticky, logo (se houver) + nome + "Cardápio digital";
   à direita botão "Ver cardápio" (âncora `#cardapio`). Sem Entrar/Começar.
2. **Hero** - banner/cor da marca, nome, chip de cidade, chamada e CTAs
   "Ver cardápio" e "Escolher mesa".
3. **Sobre** - texto do dono; se vazio, parágrafo de fallback com nome + cidade.
   Ao lado, fatos reais: nº de itens, categorias e mesas.
4. **Informações** - horário (fallback "Consulte a equipe"), endereço (ou cidade),
   telefone (só se preenchido).
5. **Cardápio** - `PublicMenu` com `showHero={false}` (grade + busca + CTA final).

Semântica de acesso: `#cardapio` é âncora do próprio header.

### Banco

Migração idempotente `supabase/03_perfil_publico.sql`:

- `alter table public.restaurants add column if not exists` para
  `description`, `hours`, `address`, `phone` (text, default `''`).
- Recria a view `restaurants_public` incluindo as 4 colunas (view não é protegida por
  RLS; expõe só o que a página pública precisa e continua filtrando `status in
  ('ativo','teste')`).

`fetchPublicRestaurant` e `fetchMembership` ganham cadeia de fallback em 3 níveis
(colunas novas → colunas da migração 02 → colunas básicas), para o painel e o cardápio
continuarem funcionando antes de a migração ser executada.

Edição: novo cartão **"Sobre o restaurante"** em `MenuStudio` ("Meu cardápio"), ao lado
de "Aparência do cardápio", salvando via `updateRestaurantBrand` estendido.

## 4. Nome salvo por 4h na mesa

- Formato salvo passa a ser `{ name, ordered, savedAt }`.
- Expira quando `agora - savedAt > 4h` **ou** quando a comanda da mesa é fechada
  (o que vier primeiro). O TTL existe porque nada limpa o localStorage se a pessoa não
  voltar a abrir o site.
- Registro sem `savedAt` (formato antigo) é tratado como expirado e apagado.
- `savedAt` é renovado a cada identificação (inclusive ao trocar o nome).
- Só vale para a chave `mesa-guest-<restaurante>-<mesa>`; o nome de demonstração do
  painel (`mesa-demo-name`) não muda.

## 5. Abas removidas

A barra "Explorar cardápio / Comanda compartilhada / Identificação" sai. As três telas
continuam; muda só a navegação:

| De | Para | Controle |
| --- | --- | --- |
| menu | comanda | botão "Ver comanda" no cabeçalho (antes só existia na sidebar `hidden xl:block`, inacessível no celular) |
| menu | identificação | "Não é {nome}? Trocar nome" |
| identificação | menu | ao enviar o nome; link "Voltar ao cardápio" para sair sem trocar |
| comanda | menu | "Pedir mais alguma coisa" |

Sem nome, a identificação continua obrigatória (`activeView` forçado) e as outras telas
ficam inalcançáveis.

## Fora de escopo

- Campo de descrição/horário na tabela `restaurants` de demo sem backend.
- Página do restaurante para o slug demo `casa-do-patio`.
- Alteração da regra de comanda compartilhada ou do fluxo de pedido.

## Verificação

- `pnpm format` e `pnpm build` limpos.
- Conferir manualmente: painel → Cardápio do cliente (botões), QR da mesa
  (sem botões, sem abas, cor da marca), `/cardapio/<slug>` (header/sobre/sem footer),
  expiração do nome após 4h simulando `savedAt` antigo no localStorage.
