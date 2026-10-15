# S9 - Encerramento de sessão ociosa e expulsão ao liberar a mesa

## Objetivo

Dois problemas relatados no QR da mesa, mais 2 bugs pré-existentes que travam o
fluxo de reentrada:

1. **Liberar a mesa não derruba quem está dentro** - o Caixa clica em "Liberar
   Mesa", mas o aparelho que está com o cardápio aberto continua logado (PIN
   velho no `sessionStorage`, nome no `localStorage` por 4 h) e o reload da URL
   `/restaurante-santa-terezinha/mesa/2` cai direto no cardápio de novo.
2. **Mesa ociosa nunca fecha sozinha** - se uma pessoa entra e passa 15 min sem
   pedir nada, a sessão fica ativa para sempre até alguém liberar na mão.
   Enquanto isso ninguém de fora consegue entrar (precisa do PIN).

Linha do tempo combinada com o usuário:

```
T+0        abre a mesa -> session_expires_at = T+15
T+10       AVISO bloqueante: "Continuar" ou "Encerrar agora" + contador 5:00
T+10..15   se ninguém clicar -> aos 15 a sessão fecha sozinha (banco)
clique em  Continuar -> expires = agora + 15 -> próximo aviso +10 do clique
1º pedido -> o relógio some: a mesa passa a ser gerida pelo Caixa
```

A reentrada depois do kick é obrigatória **com o nome** (decisão do usuário:
"não entra, só entra de novo com o nome").

Fonte: relato do usuário em 2026-10-05 sobre o QR real. O S8 já previa o item 1
na seção "Mesa liberada no meio do uso", mas a implementação ficou incompleta.

## Premissas sobre o estado do código

- Migração 11 rodou: colunas `session_active` / `session_opened_by` /
  `session_opened_at` em `restaurant_tables`, tabela `table_pins`, 4 RPCs no
  schema `private` com `grant execute` para `anon` e `authenticated`, insert
  direto de `orders` revogado.
- O schema `private` está exposto no Data API (confirmado por sonda
  `PGRST106 -> "public, graphql_public, private"`), mas as **funções** ficam numa
  lista de toggle por função no dashboard - RPC nova exige o mesmo passo manual.
- `TableSession` (`src/data.ts:237`) = `{ active, openedBy, openedAt }`.
- `QrCustomer` (`src/App.tsx:430+`) é o dono do estado persistido:
  `mesa-guest-*` (nome, TTL 4 h em `GUEST_TTL_MS`), `mesa-pin-*`
  (`sessionStorage`, D20). O **carrinho** é `useState` dentro de `Customer.tsx`
  (`:250`) - vive enquanto o componente ficar montado, não sobrevive a reload.
- Gate: `gateEnabled = gate && !gateOff && session !== null`
  (`src/App.tsx:490`), `gateUiEnabled` acrescenta `!devicePin` (`:494`).
  O kick de PIN é **edge-triggered** (`:500-508`) e dá `return` quando a página
  carrega com a mesa já liberada (`previous === null`) - é esse o bug 1.
- `Customer.tsx:228`: `gated = gate.enabled && !bypass ? gate.view : null` e
  `activeView = billClosed ? "thanks" : (gated ?? (identified ? view : "identify"))`
  - o gate tem prioridade sobre a identificação (D21), por isso o kick limpar o
    nome é o que força a identificação de novo.
- Realtime: canal `menu-tables` (`src/lib/hooks.ts:156`) refaz o fetch de mesas
  quando `restaurant_tables` muda; `usePublicMenu` expõe `reload()` (`:171`).
- `release_table_session` exige `private.is_member(...)` dentro da função
  (`supabase/11_seguranca_comanda.sql:315`): **anon não pode liberar a mesa**,
  então o fallback do aparelho precisa de RPC própria.
- `session_opened_at` nunca é comparado com `Date.now()` em lugar nenhum; não
  existe nenhum timer de ociosidade no repo.
- `open_table_session` está quebrado no QR real: o front manda `pin: ""`
  (`src/App.tsx:1061`) e o SQL faz `coalesce(p_pin, random())` - `''` não é null
  -> `invalid_pin`. Mesmo se desse certo, `openTableSession` descarta o `pin`
  que a RPC devolve (`src/lib/realdata.ts:518`) enquanto `src/App.tsx:1064`
  exige `result.pin` -> quem abre nunca guarda o código.
- Repo sem test runner (T6): verificação é `npx tsc --noEmit` + `pnpm format` +
  `pnpm build` + checklist manual. Migrações são SQL manual no Dashboard,
  idempotentes, e **quem implementa não roda a migração** - só escreve e
  atualiza `PUBLICACAO.md`.
- Repo não é um repositório git (sem commit possível).

## Escopo

### Entra

- Migração `supabase/12_sessao_ociosa.sql`.
- Colunas `session_expires_at` e `session_close_reason` em `restaurant_tables`.
- 2 RPCs novas (`security definer`): `keep_table_session` e `end_table_session`.
- Correção de `open_table_session` (`nullif(p_pin, '')`) e de
  `openTableSession` (devolver o `pin`).
- Kick ao ficar inativa: limpa PIN + nome, aviso, carrinho preservado.
- Modal bloqueante de ociosidade (10 min de aviso + 5 de graça) no QR real e no
  demo.
- Job `pg_cron` fechando mesa expirada sem pedidos (best-effort).
- `PUBLICACAO.md` com os passos manuais (migração, toggle das RPCs, pg_cron).

### Fica de fora

- Configuração por restaurante do tempo de ociosidade (constante fixa, D25).
- Aviso/indicador de expiração no painel da equipe (YAGNI; o Caixa vê a mesa
  ficar livre pelo realtime).
- Fecho de sessão por servidor agendado sem pg_cron (Edge Function/cron externo)
  - o fallback é o próprio aparelho + o Caixa.
- Histórico de sessões encerradas (mesma restrição do S8).
- Rate-limit de rede para `keep_table_session` (a trava continua sendo a
  contagem de falhas do `_check_pin`).

## Decisões

Continua a numeração do S8.

| # | Decisão | Por quê |
|---|---|---|
| D24 | O tempo mora no banco (`restaurant_tables.session_expires_at`) | D1 do S8: enforcement no banco. Sem coluna, "Continuar" não teria onde gravar e o cron não teria o que olhar |
| D25 | Janela fixa de **15 min**, aviso em `expires_at - 5 min` (T+10) | número pedido pelo usuário; o front só lê `expires_at` e subtrai a constante `IDLE_WARNING_MS` |
| D26 | "Continuar" soma **+15 min a partir do clique** | "se clicar em sim espera mais 10 min" - o relógio zera, não só o aviso |
| D27 | O relógio **some no 1º pedido** (`create_order` zera `session_expires_at`) | "não pedir nada": quem já pediu é comanda de Caixa, não alvo da regra |
| D28 | Aviso em **modal que bloqueia** a tela | decidido com o usuário; se ignorar, os 5 min correm sozinhos |
| D29 | `keep`/`end` validam pelo `_check_pin` (gasta tentativa) | mesma rotina do modal de PIN e da `create_order` (D1): um anônimo com o PIN é o dono da comanda, sem PIN novo = brute force travado |
| D30 | `pg_cron` a cada minuto **+ fallback no aparelho** | cron fecha mesa com navegador fechado; o aparelho fecha na hora e cobre projeto sem pg_cron |
| D31 | Kick limpa **PIN + nome**, mantém o **carrinho** | "só entra de novo com o nome"; o carrinho é estado React do componente e não é apagado em nenhum lugar |
| D32 | `session_close_reason` (`idle`/`self`/`manual`) em vez de adivinhar | sem a coluna todo fecho diria "liberada pelo caixa", inclusive o dos 15 min |
| D33 | Demo espelha a feature (mesmo componente, `expiresAt` no `localStorage`) | D4 do S8: o repo mostra feature sem banco |
| D34 | Se `guest.billClosed` o kick **não** limpa o nome | preserva a tela de obrigado + NPS do S6, que é renderizada a partir do `guest` |
| D35 | Ordem de publicação **invertida** em relação ao S8: migração primeiro, front depois | o front novo passa a selecionar 2 colunas novas; sem elas `fetchTables` cai no fallback e desliga o gate |

## Modelo de dados

### Migração `supabase/12_sessao_ociosa.sql` (idempotente)

**1. Colunas**

```sql
alter table public.restaurant_tables
  add column if not exists session_expires_at timestamptz,
  add column if not exists session_close_reason text;
```

`session_expires_at` nasce `null` (mesa livre ou comanda já pedida).
`session_close_reason` só é lido enquanto `session_active = false`.

**2. `open_table_session` (correção + relógio)**

- `v_pin := coalesce(nullif(p_pin, ''), lpad(floor(random() * 10000)::text, 4, '0'))`
  - corrige o `invalid_pin` que o QR real recebe hoje por mandar `''`.
- no `update` de abertura: `session_expires_at = now() + interval '15 minutes'`,
  `session_close_reason = null`.

**3. `keep_table_session(p_table_id uuid, p_pin text) returns jsonb`**

1. Se a mesa não existe ou `session_active = false` -> `{ok:false, error:'no_session'}`.
2. `private._check_pin(p_table_id, p_pin)` - se `ok:false` devolve tal qual
   (`pin_invalid`/`pin_locked`/`no_session`), gastando a tentativa.
3. Se `session_expires_at is null or session_expires_at <= now()` ->
   `{ok:false, error:'expired'}` (já era: sem ressuscitar sessão vencida).
4. `session_expires_at = now() + interval '15 minutes'` ->
   `{ok:true, expires_at}` (devolve o valor novo; o aparelho atualiza sem
   esperar o canal).

**4. `end_table_session(p_table_id uuid, p_pin text, p_before_expiry boolean default false) returns jsonb`**

1. Mesa inexistente ou já inativa -> `{ok:true}` (idempotente: o fallback pode
   bater em cima do cron).
2. `_check_pin` - mesma validação das demais.
3. Se `not p_before_expiry and (session_expires_at is null or session_expires_at > now())`
   -> `{ok:false, error:'not_expired'}` (um anônimo com o PIN não fecha mesa
   alheia fora da hora; `p_before_expiry = true` é o "Encerrar agora" do modal).
4. Fecha: `session_active = false`, `session_opened_by = ''`,
   `session_opened_at = null`, **mantém** `session_expires_at`,
   `session_close_reason = case when now() >= session_expires_at then 'idle' else 'self' end`.
   Apaga a linha de `table_pins`.
5. `{ok:true}`.

**5. `release_table_session` (Caixa + fecho de conta)**

- passa a setar `session_expires_at = null` e `session_close_reason = 'manual'`.

**6. `create_order`**

- depois do insert do pedido: `session_expires_at = null` (D27) - idempotente,
  vale para todo pedido da sessão.

**7. Grants (mesmo molde do S8, linhas 481-495)**

```sql
revoke all on function private.keep_table_session(uuid, text) from public, anon, authenticated;
revoke all on function private.end_table_session(uuid, text, boolean) from public, anon, authenticated;
grant execute on function private.keep_table_session(uuid, text) to anon, authenticated;
grant execute on function private.end_table_session(uuid, text, boolean) to anon, authenticated;
```

**8. `pg_cron` (best-effort)**

```sql
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule('s9-mesa-ociosa');
exception when others then
  raise notice 'pg_cron indisponivel (%): fallback no aparelho cobre', sqlerrm;
end $$;
```

Job `* * * * *`, um único `update ... returning id` seguido de `delete from
table_pins where table_id in (...)`:

- `session_active and session_expires_at is not null and session_expires_at < now()`
- **e** `not exists (select 1 from orders o where o.table_id = t.id and o.created_at >= t.session_opened_at)`
- seta `session_active=false`, `session_opened_by=''`, `session_opened_at=null`,
  `session_close_reason='idle'` e **não** zera `session_expires_at` (é a prova
  que alimenta o texto do aviso no aparelho alheio).

Agendamento envolvido em `exception when others` dentro do mesmo bloco, para a
migração não abortar se a extensão não puder ser criada.

### Ordem de publicação (D35)

1. Rodar `12_sessao_ociosa.sql` no SQL Editor.
2. Settings → API → *Functions*: ligar `keep_table_session` e
   `end_table_session` (mesma lista onde `private` foi exposto).
3. Habilitar a extensão `pg_cron` (Dashboard → Database → Extensions) - o passo
   é opcional, mas sem ele só o aparelho fecha.
4. Publicar o front novo.

Banco velho + front novo quebra o gate (`fetchTables` cai no fallback de 5
campos e `session` vira `null`); front velho + banco novo não tem nenhum
efeito.

## Linha do tempo do ocioso (aparelho)

- `expiresAt` vem em `session.expiresAt` (lido de `session_expires_at` pelo
  canal `menu-tables`).
- `IDLE_WARNING_MS = 5 * 60 * 1000` -> janela de aviso começa em
  `expiresAt - IDLE_WARNING_MS`.
- Timer único `setTimeout` para o início da janela, reagendado em
  `visibilitychange`/`focus` (browsers throttlam timers em aba de fundo);
  dentro da janela, contador de 1 s.
- Em `expiresAt`: chama `end_table_session(..., false)` e repete a cada 15 s
  enquanto a sessão seguir ativa (ver módulo B). Se a RPC estiver fora do
  expose, o texto de erro fica no modal e o cron (quando ligado) fecha em até
  60 s; sem cron, a mesa fica até o Caixa liberar.
- Qualquer atualização de `expiresAt` vinda do canal (ex.: outro aparelho
  clicou em Continuar) reagenda o timer e fecha o modal se a nova janela ainda
  não começou.

## Módulo A - Kick ao ficar inativa (bug 1)

Arquivos: `src/App.tsx` (estado), `src/Customer.tsx` (aviso).

**Gatilho (level-based, não edge)**: `session !== null` **e**
`session.active === false`. Nada de depender de `gateOff`: o estado da sessão
chega pelo canal `menu-tables` mesmo com a RPC fora do expose, e é justamente o
caso em que o kick tem que funcionar.

1. **Grace de 5 s após um `open` bem-sucedido** (`useRef` `lastOpenAt`): o
   render logo após abrir ainda enxerga a mesa como inativa (o `reload()` é
   assíncrono) e não pode apagar o PIN recém-gerado - é exatamente o motivo do
   efeito ser edge-triggered hoje.
2. `menu.reload()` logo após o `open` resolver, para convergir mais rápido.

**Ações** (idempotentes):

- `writeDevicePin(pinKey, null)` + `setDevicePin(null)` - resolve o reload da
  URL com sessão já liberada (o bug 1).
- `setGuest(null)` **exceto** quando `guest.billClosed` (D34) - o nome volta a
  ser obrigatório na reentrada.
- `setGateError("")`.
- `setSessionNotice(texto)` - **só se algo foi limpo** (havia PIN ou havia
  nome): quem abre a URL de uma mesa já livre pela primeira vez não vê aviso de
  nada. Some sozinha em 6 s ou no clique, `role="status"` - depende de
  `session.closeReason`:

| `closeReason` | Texto |
|---|---|
| `idle` | `A mesa foi encerrada por inatividade: 15 minutos sem pedido.` |
| `self` | `A comanda foi encerrada.` |
| `manual` / `null` | `A mesa foi liberada pelo caixa.` |

- O aparelho que clicou em "Encerrar agora" grava o mesmo texto localmente
  (não espera o canal para mostrar).

**PIN de sessão anterior**: a chave `mesa-pin-*` vira JSON
`{ pin, openedAt }` (valor puro legado continua aceito, com `openedAt: null`).
Se `stored.openedAt` e `session.openedAt` forem ambos não-nulos e diferentes,
o PIN é de outra sessão -> limpa. `openedAt` é gravado no `verify` (valor já
conhecido); no `open` o valor ainda é o da sessão anterior, então um efeito de
sync preenche `openedAt` assim que o valor novo chegar, **só dentro** do grace
de 5 s (fora dele, um `openedAt` desconhecido não pode apagar o PIN novo).

**O que NÃO muda**: carrinho (`useState` em `Customer`), pedidos abertos da
mesa, o `staffTablePin` do painel (já segue o `session.active`).

**Fluxo de reentrada resultante** (o que o usuário pediu):

```
kick -> aviso -> "Abrir comanda" (sem nome) -> abrir -> PIN guardado
      -> tela de identificação (nome obrigatório) -> cardápio + banner
```

`openTableSession` devolvendo o `pin` (bug 2) é pré-requisito: sem ele
`openTable` cai em `handleGateResult({ok:true})` e mostra mensagem de erro em
cima de uma sessão que abriu.

## Módulo B - Aviso de ociosidade (bug 2)

Arquivos: `src/App.tsx` (driver + condições), `src/Customer.tsx` (modal).

**Condições para exibir** (todas):

- `gate` presente, `session.active`, `session.expiresAt != null`;
- `!bypassGate` (equipe logada não leva aviso);
- `devicePin` no aparelho (só quem passou pelo gate; sem ele `keep`/`end`
  não teriam PIN para validar);
- `openOrders === 0` (D27);
- `!guest.billClosed`;
- `activeView` é `"menu"` ou `"orders"` (não no gate, não na identificação).

**Conteúdo** (modal escurecido, `role="alertdialog"`, sem sair por clique no
fundo):

- Título `Você ainda vai pedir?`
- `Sua comanda da Mesa NN será encerrada em 4:59.` (contador `mm:ss`)
- Botão primário **Continuar na mesa** -> `keep()`; sucesso joga o `expiresAt`
  novo e o modal some até a próxima janela; `expired`/`no_session` trata como
  sessão encerrada (kick); demais erros mostram `sessionErrorMessage`.
- Botão secundário **Encerrar agora** -> `end(true)`; sucesso -> kick local com
  `A comanda foi encerrada.`
- Erro de rede: texto em vermelho + os botões continuam (o contador segue
  correndo).
- Em `0:00`: dispara `end(false)` **e repete a cada 15 s** enquanto a sessão
  seguir ativa **e** `idleEnabled` seguir verdadeiro (um pedido novo desliga a
  condição e o retry morre junto com o modal); sucesso -> kick imediato, sem
  esperar o realtime.

**Driver** - `GateDriver` (`src/App.tsx:223`) ganha só os dois métodos novos;
`expiresAt` e `closeReason` chegam em `gate.session` via `TableSession` (sem
campo duplicado no driver):

```ts
keep?: () => Promise<GateResult>;
end?: (beforeExpiry: boolean) => Promise<GateResult>;
```

`QrCustomer` recebe `idleEnabled: boolean` e `sessionNotice: string` como props
novas; o modal e a faixa de aviso ficam em `Customer.tsx`, que continua sem
saber de Supabase - ele só chama `gate.keep?.()` / `gate.end?.()`.

## Demo (D33)

- `DemoSession` (`src/App.tsx:256`) ganha `expiresAt: string | null`.
- `open` do `demoGate` grava `expiresAt = now + 15 min`; `writeDemoSession`
  continua avisando as abas pelo `BroadcastChannel("mesa-demo")`.
- `keep` soma +15 min; `end(false)` só fecha se `expiresAt < now`; `end(true)`
  fecha na hora e grava `closeReason: "self"`; relógio vencido gravado como
  `"idle"`.
- Sem cron no demo: o timer do aparelho é a única imposição - é o mesmo
  fallback do QR real rodando sozinho.
- O kick usa os mesmos gatilhos do módulo A (o demo já tem `session.active` em
  `localStorage`).

## Fluxo de dados

```
[Abertura]  aparelho -> open_table_session -> restaurant_tables(session_*,
            expires_at=+15) + table_pins -> realtime menu-tables -> todos

[Aviso]     aparelho lê expires_at -> timer local -> modal
            Continuar -> keep_table_session(pin) -> expires_at=+15 -> realtime
            Encerrar  -> end_table_session(pin, true) -> inactive -> realtime

[Fecho]     aparelho em 0:00 -> end_table_session(pin, false)
            cron a cada 1 min -> update ... where expired and no orders
            Caixa      -> release_table_session (is_member) -> 'manual'
            create_order -> expires_at = null (relógio some)

[Kick]      session_active=false -> realtime -> App: limpa PIN + nome,
            mostra closeReason -> Customer volta ao gate/abertura
```

## Erros e edge cases

| Caso | Comportamento |
|---|---|
| Migração 12 não rodou | `fetchTables` erro -> fallback de 5 campos -> `session = null` -> gate desligado (fail-open, mesmo critério do S8) |
| RPC nova fora do toggle do dashboard | `PGRST202` -> `isMissingRpc` -> `keep`/`end` devolvem `unavailable` -> modal mostra erro e o cron (se ligado) fecha; sem cron, a mesa fica até o Caixa |
| pg_cron não habilitado | `DO` absorve o erro e avisa no SQL Editor; só o aparelho fecha |
| Cliente manda `keep` depois de expirado | `{ok:false, error:'expired'}` -> tratado como encerrada, kick |
| Dois aparelhos clicam juntos | `keep`/`end` são idempotentes; o segundo `end` responde `ok:true` sem efeito |
| Mesa com pedido no meio da janela de graça | corrida com o cron: se o cron venceu, `create_order` responde `no_session`; o modal bloqueante dos 10 min é o antídoto |
| Pedido confirmado exatamente em `0:00` | `openOrders > 0` derruba `idleEnabled` -> modal e retry somem; `create_order` deixou `expires_at` null, então nem o cron fecha mais |
| Aba em segundo plano no momento do aviso | `setTimeout` é throttlado -> reagendar em `visibilitychange`/`focus` recalculando a partir do `expiresAt` (sem drift) |
| Quem está só na identificação quando o relógio zera | sem `devicePin` no aparelho -> sem modal; kick chega pelo canal quando fechar |
| Fecho de conta (S6) | `release` grava `'manual'`, mas `guest.billClosed` segura o nome -> obrigado + NPS seguem (D34) |
| Quem abriu a mesa e recarrega antes do canal chegar | grace de 5 s + `menu.reload()`; sem isso o kick apagaria o PIN novo |
| `session_expires_at` de uma mesa já liberada | `release` zera; só o cron preserva (é a prova do `idle`) |
| PIN legado no `sessionStorage` (valor puro) | aceito, `openedAt: null` -> sem comparação de sessão |

## Riscos

1. **`pg_cron` pode não estar disponível** no projeto (plano free, extensão
   desligada). Sem ele, mesa abandonada com navegador fechado continua ativa
   até o Caixa liberar - escrito em `PUBLICACAO.md` como passo opcional mas
   recomendado.
2. **Toda RPC nova precisa ser ligada no dashboard.** É a mesma pegadinha do
   expose de `private`: se faltar, o QR avisa mas não fecha sozinho.
3. **Modal bloqueante incomoda cliente que só está olhando o cardápio.** É o
   comportamento pedido (D28); a saída é um clique em "Continuar".
4. **`Customer.tsx` e `Operations.tsx` são os arquivos mais disputados do repo**
   (risco 3 do S8) - este S mexe só no `Customer.tsx`.
5. **Duas constantes de tempo em lugares diferentes** (15 min no SQL, 5 min no
   front). Se um dia mudar uma, tem que mudar a outra - comentário nas duas
   apontando a outra arquivo.

## Verificação

Sem test runner (T6): `npx tsc --noEmit` + `pnpm format` + `pnpm build` verdes e
checklist manual.

1. QR real: mesa livre -> "Abrir comanda" -> identificação (nome) -> cardápio
   **sem mensagem de erro** e banner `PIN da Mesa: NNNN` (bug 2 corrigido; hoje
   o `''` que o front manda volta `invalid_pin` e o `pin` devolvido é descartado).
2. Mesa aberta, aba anônima com o PIN -> Caixa "Liberar Mesa" -> o aparelho
   dentro recebe o aviso, limpa o nome e volta para "Abrir comanda"; reload da
   URL continua fora (bug 1 corrigido).
3. Relógio: abrir mesa, não pedir, aos 10 min aparece o modal bloqueante com
   contagem regressiva; sem clicar, aos 15 a sessão fecha e a mesa aparece
   livre no Caixa.
4. "Continuar" -> contador some e volta a avisar 10 min depois.
5. "Encerrar agora" -> fecha na hora e mostra `A comanda foi encerrada.`
6. Enviar pedido aos 12 min -> sem aviso depois disso (`expires_at = null`).
7. Fecho de conta -> tela de obrigado + NPS continua aparecendo (D34).
8. Demo `/mesa/1` -> repete os testes 3, 4, 5 e 6 (relógio, Continuar,
   Encerrar agora, pedido desliga o relógio), sem Supabase.
9. Banco sem pg_cron -> aviso no SQL Editor, o resto funciona (fecha pelo
   aparelho).

### Resultado da verificação (2026-10-05)

**Verde no demo** (script CDP headless `%TEMP%\opencode\s9.mjs`, 36/36 checks,
`npx tsc --noEmit` + `pnpm format` + `pnpm build` saídos com exit 0):

- Teste 8: relógio nasce ~+15 min ao abrir; modal bloqueante aos 10 min com
  contador `m:ss`; "Continuar na mesa" zera o contador para +15 min; "Encerrar
  agora" fecha na hora (`closeReason: "self"`, aviso `A comanda foi
  encerrada.`, PIN apagado, gate volta); 0:00 fecha sozinho (`closeReason:
  "idle"`, aviso de inatividade); 1º pedido zera `expiresAt` (D27).
- Teste 2 (caminho do kick, modo demo): URL recarregada com mesa livre +
  PIN/nome velhos -> aparelho limpo, aviso da faixa e gate "Abrir comanda".
- Teste 7: fecho de conta -> obrigado + NPS com o nome preservado (D34) e sem
  faixa de kick.

**Pendente de migração 12 + toggle das RPCs no Dashboard** (a função saiu do
schema cache antes do expose):

- Teste 1 (bug 2 no QR real): o caminho do front está verde no demo (PIN no
  banner e gravado como JSON); falta `open_table_session` de volta no expose.
- Teste 2 no Caixa real ("Liberar Mesa") e teste 9 (pg_cron): dependem da
  migração 12 rodada.

**Bug encontrado e corrigido pelo teste 7**: o kick level-based e o efeito de
`billClosed` corriam no mesmo commit do "Fechar conta (demo)" - o kick lia o
guest antigo, apagava o nome e a tela de obrigado nunca nascia. Corrigido em
`handleCloseBill` (`src/App.tsx`), que marca `billClosed` antes de soltar a
sessão, na mesma condição do efeito.

## Checklist de implementação

- [x] `supabase/12_sessao_ociosa.sql` (colunas, `open` corrigido, `keep`, `end`,
      `release`/`create_order`, grants, pg_cron)
- [x] `src/lib/realdata.ts`: `TABLE_SESSION_FIELDS` + `sessionOf` com
      `expiresAt`/`closeReason`; `openTableSession` devolve `pin`;
      `keepTableSession`; `endTableSession`; erros novos em
      `SESSION_ERROR_MESSAGES` (`expired`, `not_expired`)
- [x] `src/data.ts`: `TableSession` com `expiresAt` e `closeReason`
- [x] `src/App.tsx`: kick level-based + grace + sync de `openedAt`; JSON no
      `mesa-pin-*`; props `idleEnabled`/`sessionNotice`; driver com
      `keep`/`end`; demo com `expiresAt`
- [x] `src/Customer.tsx`: modal de ociosidade + faixa de aviso
- [x] `PUBLICACAO.md`: migração 12, toggle das 2 RPCs, pg_cron, ordem
      (migração -> expose -> front)
- [x] Corrida S6 x S9 em `handleCloseBill` (achado pelo teste 7): `billClosed`
      marcado no mesmo commit em que a sessão some, antes do kick
- [x] `npx tsc --noEmit`, `pnpm format`, `pnpm build`, checklist manual
      (demo: 36/36 via `%TEMP%\opencode\s9.mjs`; QR real pendente da migração 12)

### Desvios em relação ao texto do spec

- `GateDriver.keep/end` recebem o `pin` como parâmetro (`keep?: (pin: string)
  => ...`) em vez de serem sem argumento: o PIN vive no `QrCustomer`
  (`mesa-pin-*`), e o `Customer` chama um wrapper que o repassa - o driver
  (montado no `App`) nunca enxerga esse estado.
- `GateResult` ganhou `code?: string` (código cru) além de `error` já
  traduzido: é o que permite tratar `expired`/`no_session` como kick sem
  casar string traduzida.

## Fora deste spec

- Qualquer coisa do KDS, GPS ou régua de valor do S8 (intocados).
- Mudança nas policies de `orders`/`table_pins`.
- Configuração do tempo pelo painel.
