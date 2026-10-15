# S8 — Sistema de segurança anti-fraude e proteção de comanda

## Objetivo

Três travas anti-trote no fluxo de comanda coletiva por QR Code:

1. **PIN dinâmico de mesa** — a primeira pessoa que lê o QR abre a mesa e recebe um
   PIN de 4 dígitos para repassar aos amigos; quem chega depois precisa digitá-lo.
2. **Geolocalização opcional** — com a flag ligada, o cliente é checado contra o
   raio do restaurante; quem nega o GPS não é bloqueado, só fica marcado.
3. **Alerta de alto valor no KDS** — pedido grande ou marcado como `gps_unverified`
   acende em amarelo e espera o garçom validar antes de entrar em preparo.

Fonte: `anotação` (a mesma do roadmap). Este spec traduz a anotação para o código
que existe; onde diverge, a decisão está registrada na tabela abaixo.

## Premissas sobre o estado do código

- Existe `restaurant_tables` com `active`, sem nenhuma coluna de sessão ou PIN.
- `orders_insert` (anon) só exige mesa ativa e do mesmo restaurante — não valida
  PIN. `orders` e `order_items` têm `grant insert` para `anon` **e** para
  `authenticated`, e nenhuma policy checa membership no insert.
- Não há `total` em `orders`: o total é somado no front (`orderTotal`).
- O anon consegue `select` em `restaurant_tables`, e a tabela está na publication
  de Realtime (canais `menu-tables` e `panel-tables` já existem).
- `orders` também está na publication (canal `panel-orders` e `table-orders`).
- `QrCustomer` (em `App.tsx`) é o dono do estado persistido da mesa
  (`mesa-guest-*`, TTL 4h). `Customer` tem `view: "menu" | "orders" | "identify"` e
  força `"identify"` quando não há nome.
- O painel tem 6 seções: `cardapio`, `customer`, `kitchen`, `cashier`,
  `notificacoes`, `manager`. `manager` já usa sub-abas.
- O demo (`casa-do-patio`) não tem Supabase: estado em `mesa-demo-*` +
  `BroadcastChannel("mesa-demo")`.
- Repo sem test runner (T6). Migrações são SQL manual no Dashboard, idempotentes,
  e **quem implementa não roda a migração** — só escreve e atualiza
  `PUBLICACAO.md`.

## Escopo

### Entra

- Migração `supabase/11_seguranca_comanda.sql`.
- 4 RPCs (`security definer`) de sessão/validação/pedido.
- Revogação do `insert` direto de `orders`/`order_items`/`order_item_extras`.
- Fluxo do cliente: abrir mesa, banner de PIN, modal de PIN, trava de erros.
- Chip de localização no cabeçalho do cardápio + bloqueio de envio.
- Sub-aba "Segurança" em Gestão do restaurante.
- "Liberar Mesa", "Regenerar PIN" e indicador de sessão em Caixa & mesas.
- Card amarelo de confirmação no KDS (trava de 2 etapas).
- Demo completo (PIN, GPS simulado, alerta).

### Fica de fora

- Camada de rede/bridge/ePOS (D15 do S7, mesma lógica aqui).
- Rate-limit de infraestrutura — a trava de brute force é a contagem de falhas
  dentro da própria mesa.
- Notificação/e-mail para o dono sobre pedidos suspeitos.
- Histórico de sessões encerradas (a linha some quando a mesa é liberada).
- Mudança em `orders_select`: a comanda continua legível para quem já passou da
  identificação. Proteger a leitura é um S9 se um dia fizer sentido.

## Decisões

| # | Decisão | Justificativa |
|---|---|---|
| D1 | PIN **enforçado no banco** (RPC), não só na UI | [DECISÃO] usuário — segura quem inspeciona a rede/console, não só o trote comum |
| D2 | **Spec único** (módulos 1+2+3) | [DECISÃO] usuário — os módulos formam uma cadeia de dependências |
| D3 | KDS com **trava de 2 etapas**: `[Validado pelo Garçom]` limpa a flag e só então aparece "Iniciar preparo" | [DECISÃO] usuário — "o status de preparo aguarda o clique do garçom" |
| D4 | **Demo completo** (PIN, GPS simulado, alerta) | [DECISÃO] usuário — padrão do repo de mostrar a feature sem banco |
| D5 | **Botão "Liberar Mesa" separado** e o "Fechar conta" também zera a sessão | [DECISÃO] usuário — cobre mesa abandonada e fecho normal |
| D6 | Config no **Gestão** (sub-aba Segurança); mesa no **Caixa** | [DECISÃO] usuário — configuração ≠ operação |
| D7 | PIN errado → **fica no modal** | [DECISÃO] usuário — view única, sem cardápio aberto com envio bloqueado |
| D8 | GPS checado **na entrada**, com chip aviso (sem travar a tela) | [DECISÃO] usuário — não surpreende com bloqueio depois do carrinho pronto |
| D9 | Régua = **total do pedido + soma da mesa em 10 min** | [DECISÃO] usuário — pega o trote fatiado |
| D10 | **Só o painel regenera** o PIN | [DECISÃO] usuário — ninguém de fora troca o código da mesa |
| D11 | **RPC `private.create_order(...)`** em vez de coluna transitória em `orders` | [DECISÃO] usuário — o PIN nunca toca uma tabela, então não vaza em `select` nem no payload de Realtime |
| D12 | `pin_code` guardado **em texto puro** numa tabela sem policy de anon | A proteção vem da impossibilidade de leitura; com texto puro o Caixa consegue mostrar o PIN atual sem derrubar os outros aparelhos (um hash exigiria regenerar) |
| D13 | Sessão da mesa em **colunas de `restaurant_tables`**, PIN em **`table_pins` separada** | `restaurant_tables` já está na publication → abertura/liberação chegam em tempo real de graça; `table_pins` fica **fora** da publication de propósito |
| D14 | Configurações em **`security_settings jsonb`** em `restaurants` (a anotação pedia 5 colunas soltas) | Mesmo molde de `print_settings`/`theme`/`qr_style` — 1 coluna, 1 tier na cadeia de select |
| D15 | `revoke insert` de `orders`/`order_items`/`order_item_extras` para **anon e authenticated**; só a RPC escreve | Sem isso o enforcement não vale nada. Fecha de quebra o furo de hoje (qualquer conta autenticada inseria pedido em qualquer restaurante) |
| D16 | Pedido do **painel não é flagrado** (`requires_confirmation` só para cliente) | É pedido do garçom, não trote |
| D17 | `high_value_threshold <= 0` desliga só a régua de valor | Permite deixar só o GPS ativo |
| D18 | `security_settings` visível para o visitante | O endereço já é público; a coordenada não acrescenta vazamento novo |
| D19 | Sem vitest | T6 |
| D20 | PIN do aparelho em **`sessionStorage`** (`mesa-pin-<restaurante>-<mesa>`), não `localStorage` | Desvio do texto original registrado aqui: a chave é por aba, então a aba anônima do teste cai na tela de PIN como um celular novo cairia, e fechar o navegador limpa o código |
| D21 | Gate de PIN tem **prioridade sobre a identificação** (ordem da tela: fecho da comanda → gate → nome → cardápio) | Abrir comanda é ação de mesa, não de pessoa; e sem isso a aba anônima de teste pararia na pergunta do nome em vez do PIN |
| D22 | Fecho **por pessoa** não libera a sessão — só `scope: "mesa"` chama `release_table_session` | A mesa continua com gente sentada e o PIN de quem abriu ainda é o da comanda; fechar a conta inteira sim, é ela que esvazia a mesa |
| D23 | Demo ganha uma barra **"Sandbox S8"** na rota QR (GPS ligado + simulação dentro/fora/sem permissão + limiar) e grava as flags de risco em TS | O KDS exige login, então sem sandbox a régua de GPS/valor não seria testável no demo; as flags ficam invisíveis por ora (precedente do S7: pedido do QR demo não aparece no KDS) |

## Modelo de dados

### Migração `supabase/11_seguranca_comanda.sql`

Idempotente, cabeçalho `-- ===` no padrão das anteriores.

```sql
-- sessão da mesa (visível: já está na publication de realtime)
alter table public.restaurant_tables
  add column if not exists session_active     boolean not null default false,
  add column if not exists session_opened_by  text    not null default '',
  add column if not exists session_opened_at  timestamptz;

-- segredo da mesa: SEM policy de select para anon e FORA da publication
create table if not exists public.table_pins (
  table_id       uuid primary key references public.restaurant_tables (id) on delete cascade,
  pin_code       text not null check (pin_code ~ '^[0-9]{4}$'),
  failed_attempts int not null default 0,
  locked_at      timestamptz,
  created_at     timestamptz not null default now()
);

alter table public.restaurants
  add column if not exists security_settings jsonb not null default
    '{"requireGps": false, "latitude": null, "longitude": null,
      "maxDistanceMeters": 100, "highValueThreshold": 150}'::jsonb;

alter table public.orders
  add column if not exists gps_unverified        boolean not null default false,
  add column if not exists requires_confirmation boolean not null default false,
  add column if not exists confirmation_reason   text    not null default '';
```

RLS de `table_pins`:

- `table_pins_read` / `table_pins_write`: `for all` com
  `private.is_member` do restaurante da mesa (select/insert/update/delete).
- Nenhuma policy para `anon`. Sem `grant select` para `anon`.
- Fora da publication `supabase_realtime`.

Revogações:

```sql
revoke insert on public.orders, public.order_items, public.order_item_extras
  from anon, authenticated;
grant  execute on function private.open_table_session, private.verify_table_pin,
  private.create_order, private.release_table_session
  to anon, authenticated;
```

A migration é atômica: sem ela a RPC não existe **e** o insert continua
liberado; com ela, a RPC existe **e** o insert está revogado. Por isso o fallback
do front (abaixo) funciona nos dois estados.

### As 4 RPCs (`security definer`, `set search_path = public, pg_temp`)

**`private.open_table_session(p_table_id uuid, p_opened_by text, p_pin text)
returns jsonb`**

1. Confirma que a mesa existe e está `active`.
2. `insert into table_pins (table_id, pin_code) values (...)
   on conflict (table_id) do nothing` — se nada foi inserido, a mesa já tinha
   sessão → `{ok: false, error: "already_open"}`.
3. Só se inseriu: `update restaurant_tables set session_active = true,
   session_opened_by = p_opened_by, session_opened_at = now() where id = ...`
4. Retorna `{ok: true}`.

Atômico: dois aparelhos abrindo juntos → um recebe `already_open` e cai no modal.

**`private.verify_table_pin(p_table_id uuid, p_pin text) returns jsonb`**

- Sem linha em `table_pins` → `{ok: false, error: "no_session"}`.
- `locked_at is not null` → `{ok: false, error: "pin_locked"}`.
- `pin_code <> p_pin` → `failed_attempts + 1`; se chegar a 10, `locked_at = now()`
  e o erro vira `pin_locked`; senão `pin_invalid`.
- Certo → zera `failed_attempts`, `{ok: true}`.

Não existe argumento `count_failure`: a função **sempre** conta. O modal e a
`create_order` passam pela mesma rotina privada `private._check_pin(table_id,
pin)`, sem `grant` — quem bate direto na `create_order` também gasta tentativas.

**`private.create_order(p_table_id uuid, p_customer_name text,
p_customer_phone text, p_items jsonb, p_pin text, p_gps_unverified boolean)
returns jsonb`**

1. Deriva `restaurant_id` da mesa (nunca aceita do caller).
2. Se `not private.is_member(auth.uid(), ...)` → exige linha em `table_pins` com
   `pin_code = p_pin` e `locked_at is null` (via a mesma rotina, contando falha).
   Membro (painel) entra sem PIN.
3. `total` = soma de `unit_price * quantity` do `p_items`.
4. `soma_10min` = soma dos pedidos da mesa com `created_at > now() - interval
   '10 minutes'`.
5. `requires_confirmation = gps_unverified
   or (limite > 0 and (total >= limite or soma_10min >= limite))`
   — só quando não é membro (D16).
6. Grava `confirmation_reason` com as partes que valeram, juntas por `+`:
   `value`, `accumulated`, `gps`. Sem isso o KDS não teria como distinguir um
   pedido flagrado pelo acumulado de um flagrado pelo próprio valor (o front não
   enxerga a soma de 10 min da mesa).
7. Insert de `orders` → `order_items` → `order_item_extras`, a partir do JSON.
   O trigger `decrement_stock` continua disparando; exceção é capturada e
   devolvida como `{ok: false, error: "stock"}`.
8. Retorna `{ok: true, order_id}`.

Erros posíveis: `no_session`, `pin_invalid`, `pin_locked`, `stock`,
`table_inactive`, `empty_cart`.

**`private.release_table_session(p_table_id uuid) returns void`**

`update restaurant_tables set session_active = false, session_opened_by = '',
session_opened_at = null` + `delete from table_pins`. Exige member (policy).

"Regenerar PIN" não tem RPC: o Caixa faz um `update table_pins set pin_code = ...,
failed_attempts = 0, locked_at = null` (1 statement, member) — é isso que
destrava a mesa.

### Tipos e persistência (front)

Em `src/data.ts` (mesmo lugar de `normalizePrintSettings`):

```ts
export type SecuritySettings = {
  requireGps: boolean;
  latitude: number | null;
  longitude: number | null;
  maxDistanceMeters: number;
  highValueThreshold: number;
};
export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  requireGps: false, latitude: null, longitude: null,
  maxDistanceMeters: 100, highValueThreshold: 150,
};
export function normalizeSecuritySettings(value: unknown): SecuritySettings | null;
export type GpsState = "checking" | "inside" | "outside" | "unverified";
export type TableSession = { active: boolean; openedBy: string; openedAt: string | null };
```

`normalizeSecuritySettings` devolve `null` para `null`/`undefined`/não-objeto e
aplica default por campo (o consumo usa
`restaurant.security_settings ?? DEFAULT_SECURITY_SETTINGS`).

Em `src/lib/auth.ts`, a cadeia de tiers ganha um degrau a mais (mesmo padrão do
S7): `MEMBER_SECURITY_FIELDS` no primeiro select, cai um nível se o banco não
tiver a migração. `fetchPublicRestaurant` ganha o mesmo tier para
`security_settings`. `fetchTables` ganha tier com as 3 colunas de sessão.

Em `src/lib/security.ts` (novo): `haversineMeters(a, b)`, `checkGps(settings,
coords)` → `GpsState`, `generatePin()` (4 dígitos via `crypto.getRandomValues`).
Funções puras, sem dependência de Supabase — é o que o demo reusa.

## Módulo 1 — PIN da mesa

### Onde o estado vive

Em `QrCustomer` (`App.tsx`), junto do `guest`, porque ele já é o dono do
`localStorage` da mesa. Chave nova `mesa-pin-{restaurantKey}-{table}` guardando o
PIN daquele aparelho. O estado de sessão (`active`, `openedBy`, `openedAt`) vem
do `fetchTables` e sincroniza pelo canal `menu-tables` que já existe.

`Customer` ganha duas views: `view: "menu" | "orders" | "identify" | "open" | "pin"`,
e o `activeView` passa a ser:

```
billClosed ? "thanks"
: !identified ? "identify"
: needsGate ? (session.active ? "pin" : "open")
: view
```

`needsGate` = sessão ativa sem PIN no storage, ou sessão livre sem eu ser o
abridor. Quem acabou de abrir a mesa não passa por gate nenhum.

### Abrir a mesa (`view "open"`)

Depois da identificação obrigatória (hoje já é assim), o client gera o PIN e
chama `open_table_session(nome, pin)`. Sucesso → guarda no storage e mostra o
banner. `already_open` → refaz a leitura e cai no modal.

### Modal (`view "pin"`)

`Mesa em uso por {session.openedBy}. Digite o PIN de 4 dígitos para acessar a
comanda.` Campo de 4 dígitos (`inputMode="numeric"`, `maxLength=4`).

- Certo → guarda no storage, libera o cardápio.
- Errado → continua no modal: `PIN incorreto. Solicite o código a quem já está na
  mesa.` (D7 — não abre o cardápio).
- `pin_locked` → `Mesa bloqueada temporariamente por tentativas. Chame o garçom.`
- `no_session` → a mesa foi liberada; volta para `view "open"`.

### Banner do PIN

No cabeçalho do `Customer`, fixo durante toda a visita:

```
PIN da Mesa: 4821  ·  Compartilhe com seus amigos
```

Fundo do accent do tema, monoespaçado. Só aparece para quem
tem o PIN (abridor ou quem digitou corretamente).

### Mesa liberada no meio do uso

O canal `menu-tables` entrega o `session_active` virando `false` → o aparelho
limpa o `mesa-pin-*`, mostra um aviso (`A mesa foi liberada pelo caixa`) e o
`needsGate` recai no modal/abertura. **Carrinho preservado** — ele reentra e
refaz o envio.

### Envio do pedido

`onOrder` (hoje → `createOrder`) passa a chamar `createOrder` de `realdata.ts`
com `{ pin, gpsUnverified }`, que invoca a RPC. Se a função não existir no banco
(`42883` / `PGRST202`), cai para os 3 inserts diretos de antes — **sem PIN**,
comportamento idêntico ao de hoje. Essa é a mesma cadeia de fallback que o repo
já usa nos selects.

## Módulo 2 — Geolocalização

### Configuração (Gestão → sub-aba "Segurança")

Dois cartões:

- **Localização obrigatória**: toggle `requireGps`, campo de latitude, campo de
  longitude, botão **"Usar minha localização"** (preenche os dois), campo
  `maxDistanceMeters` (default 100). O toggle só salva se as coordenadas
  estiverem preenchidas — validação no form.
- **Alerta de pedido alto**: campo `highValueThreshold` (default 150,00), com a
  nota `≤ 0 desliga o alerta de valor (o GPS continua valendo)`.

Escrita por `updateSecuritySettings(restaurantId, settings)` em `realdata.ts`,
no molde exato de `updatePrintSettings` (normaliza, `.select("id")`, devolve
string de erro).

### Checagem no cliente

Roda **uma vez na entrada** (D8), antes do cardápio, e o resultado vira um chip
no cabeçalho, ao lado do chip de mesa e do banner de PIN:

| Estado | Chip | Efeito |
|---|---|---|
| `checking` | `Verificando localização…` | nada travado |
| `inside` | `Localização confirmada` (verde) | nada travado |
| `outside` | `Fora do estabelecimento` (vermelho) | botão de enviar pedido desabilitado + `Você precisa estar no estabelecimento para fazer um pedido` |
| `unverified` | `Localização não verificada` (âmbar) | nada travado, pedido sai com `gps_unverified = true` |

Vira `unverified` quando: a permissão é negada, `navigator.geolocation` não
existe, a chamada estoura o timeout de **8 s**, ou `requireGps` está ligado com
lat/lng nulo. O pedido sai com `gps_unverified` como argumento da RPC.

**Registrado como limitação:** a anotação diz que o fallback "aplica o PIN de
forma obrigatória". Isso se auto-satisfaz — o PIN já é obrigatório para todos
(D1). O efeito real do fallback é a flag `gps_unverified`, que alimenta o Módulo
3. Não medimos o S8 por um critério que não faz nada.

**Registrado como sinal, não prova:** `gps_unverified` vem do client. Quem mente
já passou pela barreira do PIN.

### Demo

A sub-aba Segurança existe também no demo, com um campo extra **"Simular
posição"**: `Dentro do raio` / `Fora do raio` / `Negar permissão`. É o que
permite testar os três estados do chip sem depender de localização real.

## Módulo 3 — Alerta de alto valor no KDS

### Regra

Dentro da `create_order`, antes do insert:

```
gps_unverified = true
ou (limite > 0 e (total do pedido >= limite
                  ou soma da mesa em 10 min >= limite))
→ requires_confirmation = true
```

Só para pedido de cliente (D16). `orders` já está na publication, então o card
chega em tempo real sem nada novo.

### UI (`Kitchen`, `Operations.tsx`)

Enquanto `requires_confirmation = true`, o pedido continua na coluna
**Recebidos**, mas:

- fundo `#fff8dc`/borda `#e7ac40` (o mesmo amarelo do chip "Novo pedido" das
  Notificações), ícone `⚠️`;
- título `CONFIRMAR COM A MESA` e o **motivo real**, vindo de
  `confirmation_reason` — `value` → `Pedido > R$ {limite}`,
  `accumulated` → `Acumulado de R$ {limite} em 10 min`, `gps` →
  `GPS não verificado`. As partes são unidas por ` · ` quando há mais de uma;
- **não** renderiza o botão "Iniciar preparo" (D3);
- renderiza **[Validado pelo Garçom]** → `confirmOrder(id)`, que zera
  `requires_confirmation` e `confirmation_reason` → o card volta ao normal e aí
  mostra "Iniciar preparo".

`fetchOpenOrders` passa a selecionar `requires_confirmation`, `gps_unverified` e
`confirmation_reason`. O `limite` do texto vem de
`restaurant.security_settings.highValueThreshold`, que o painel já tem.

Estatísticas do topo, auto-print e impressão continuam iguais.

## Painel

### Caixa & mesas (`Cashier`)

Por mesa com sessão ativa, um bloco de status:

```
Sessão aberta por Ana às 19:42   PIN 4821
[Liberar Mesa]  [Regenerar PIN]
```

- **Liberar Mesa** → `release_table_session`. Confirmação em dois cliques (é
  destrutivo para quem está na mesa).
- **Regenerar PIN** → `update table_pins` com PIN novo e `failed_attempts = 0`.
  Mostra o PIN novo na tela. É também a forma de destravar uma mesa bloqueada.
- Se não há sessão, os botões de sessão não aparecem (só a edição de mesa que já
  existe).

### Fechar conta (`closeBill`)

Além do que já faz, chama `release_table_session` (D5). Se não houver sessão, a
RPC é no-op.

### Gestão → sub-aba "Segurança"

Descrita no Módulo 2. Entra no array de sub-abas ao lado de `products`,
`categories`, `team`, `qr`, `bills`.

## Demo

Espelhado em estado local, sem tocar no Supabase:

- Sessão em `mesa-demo-session-{mesa}` (`{active, openedBy, openedAt, pin}`),
  sincronizada pelo `BroadcastChannel("mesa-demo")` que já existe — abrir em duas
  abas reproduz o comportamento em tempo real.
- Mesmas views `open`/`pin`, mesmo banner, mesmo modal.
- `createOrder` demo valida o PIN localmente e aplica a régua em TS: total do
  pedido e soma da mesa em 10 min sobre as `mesa-demo-orders`.
- Chip GPS com a posição simulada da sub-aba Segurança.
- Card amarelo no KDS demo aparece naturalmente, porque ele já lê `status` das
  orders locais.

`security_settings` do demo vem de `data.ts` com os mesmos defaults.

## Fluxo de dados

**Abrir mesa** → client gera PIN → `open_table_session` → `table_pins` + colunas
de sessão em `restaurant_tables` → publication → canal `menu-tables` → todos os
aparelhos e o Caixa veem `session_active = true`.

**Entrar na mesa** → client lê sessão → sem PIN no storage → `verify_table_pin`
→ ok: storage + banner; erro: modal com a mensagem; 10 erros: `locked_at`.

**Enviar pedido** → client chama `create_order(pin, gpsUnverified)` → valida PIN
→ calcula total + soma de 10 min → grava pedido com `requires_confirmation` →
publication `orders` → canal `panel-orders` → card amarelo no KDS.

**Liberar** → `release_table_session` → `restaurant_tables` na publication →
aparelhos limpam o PIN; `table_pins` some.

## Erros e edge cases

| Caso | Comportamento |
|---|---|
| Banco sem a migração 11 | RPC não existe → cai para os 3 inserts diretos, sem PIN. Escrito em `PUBLICACAO.md`: o enforcement só vale com a migração aplicada |
| Front novo + banco velho | funciona (fallback) |
| Front velho + banco novo | quebra — o insert foi revogado. Orem de operação: aplicar a migração **depois** de publicar o front |
| Geolocation sem resposta | timeout de 8 s → `unverified`, nunca deixa pendurado |
| `requireGps` com lat/lng nulo | `unverified` (o form impede, mas defesa no runtime) |
| Mesa inativa na URL | já cai no `TablePicker` (comportamento atual) |
| Dois aparelhos abrindo juntos | `on conflict do nothing` → um recebe `already_open` |
| Mesa bloqueada (10 erros) | "Regenerar PIN" e "Liberar Mesa" limpam `failed_attempts` |
| Mesa liberada com cliente na mesa | aviso + `needsGate` recai; carrinho preservado |
| `highValueThreshold <= 0` | só a régua de valor desliga (D17) |
| Pedido `requires_confirmation` sem ninguém clicar | fica em "received" para sempre — a casa adota o fluxo |
| Carrinho vazio | `empty_cart`, igual a hoje |
| Estoque insuficiente dentro da RPC | exceção capturada → `stock`, mesma mensagem de hoje |

## Riscos

1. **A revogação de insert (D15) é a mudança mais sensível do S.** Ela fecha um
   furo real (qualquer conta autenticada inseria pedido em qualquer restaurante),
   mas se a RPC falhar por outro motivo, o QR não consegue pedir. Por isso toda
   exceção vira `{ok:false, error}` tratado, e o fallback cobre só o caso de
   função inexistente.
2. **PIN de 4 dígitos não é autenticação forte.** Mesmo com enforcement, são 10k
   combinações — a trava é o `failed_attempts` (10 e a mesa tranca), o que empurra
   o brute force de "1 requisição" para "10 e trancar". Está escrito aqui para não
   vender o S8 como segurança criptográfica.
3. **`Customer.tsx` e `Operations.tsx` são os arquivos mais disputados do repo**
   (roadmap, colisões). Este S os toca nos dois, mas não em paralelo com outro S.
4. **Nome de quem abriu a mesa fica público** para qualquer visitante do mesmo
   restaurante (é o que a anotação pede para exibir no modal). Se algum dia isso
   incomodar, é mascarar `session_opened_by` na view pública — fora do escopo.

## Verificação

Sem test runner (T6): `npx tsc --noEmit` + `pnpm format` + `pnpm build` verdes e
checklist manual.

1. Mesa livre → identificação → banner `PIN da Mesa: NNNN` no topo.
2. Segundo aparelho (aba anônima) → modal com o nome de quem abriu → PIN certo
   entra, PIN errado fica no modal com a mensagem.
3. 10 PINs errados → `Mesa bloqueada temporariamente`; "Regenerar PIN" no Caixa
   destrava e mostra o código novo.
4. "Liberar Mesa" → os dois aparelhos veem a queda em tempo real e caem no
   gate; "Fechar conta" faz o mesmo.
5. Raio: dentro (chip verde), fora (chip vermelho + envio desabilitado), permissão
   negada (chip âmbar + `gps_unverified` no pedido).
6. Pedido ≥ 150,00 → card amarelo no KDS com `Pedido > R$ 150,00`; sem
   "Iniciar preparo"; `[Validado pelo Garçom]` → card normal.
7. 4 pedidos de R$ 40 em 10 min na mesma mesa → o quinto acende pelo acumulado.
8. `gps_unverified = true` → card amarelo com `GPS não verificado`.
9. Banco sem a migração → o pedido sai pelo caminho antigo (sem PIN), sem erro
   para o cliente.
10. Demo: os cenários 1 a 9 com a posição simulada, em duas abas.

## Checklist de implementação

- [ ] `supabase/11_seguranca_comanda.sql` (colunas de sessão, `table_pins`,
      `security_settings`, 3 colunas de `orders`, RLS, grants, revogações,
      `private._check_pin` + 4 RPCs)
- [ ] `PUBLICACAO.md` — item da migração 11 + aviso de ordem (migração depois do
      front)
- [ ] `src/data.ts` — `SecuritySettings`, `DEFAULT_SECURITY_SETTINGS`,
      `normalizeSecuritySettings`, `TableSession`, `GpsState`
- [ ] `src/lib/security.ts` — `haversineMeters`, `checkGps`, `generatePin`
- [ ] `src/lib/auth.ts` — tier de `security_settings` em `fetchMembership`
- [ ] `src/lib/realdata.ts` — tiers em `fetchPublicRestaurant` e `fetchTables`;
      `openTableSession`, `verifyTablePin`, `releaseTableSession`,
      `regenerateTablePin`, `confirmOrder`; `createOrder` com RPC + fallback;
      `updateSecuritySettings`; `fetchOpenOrders` com as colunas novas
- [ ] `src/App.tsx` — estado de sessão/PIN/GPS em `QrCustomer`
- [ ] `src/Customer.tsx` — views `open`/`pin`, banner do PIN, chip de localização
- [ ] `src/Operations.tsx` — sub-aba `security` no `Manager`; indicador +
      `Liberar Mesa`/`Regenerar PIN` no `Cashier`; card amarelo no `Kitchen`
- [ ] `src/App.tsx` — `onSecuritySettings` no `Manager` (mesmo molde de
      `onPrintSettings`)
- [ ] Demo — `mesa-demo-session-*`, régua em TS, posição simulada,
      `mesa-demo-security`
- [ ] `npx tsc --noEmit` + `pnpm format` + `pnpm build`
- [ ] Checklist manual 1-10

## Fora deste spec

Decisões compartilhadas: `2026-10-02-roadmap-s1-s7.md` (T2, T6, T7).
A fonte `anotação` continua sendo a referência de produto; este documento é o
que vale para implementar.
