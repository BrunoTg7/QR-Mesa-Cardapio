# Recibo Funcional - Design

Data: 2026-12-24
Status: aprovado pelo dono do produto (design validado em conversa)

## Contexto

O produto cresceu operando sem documento nenhum com identidade de empresa: o "recibo"
atual (`src/lib/receipt.ts`) é um comprovante de pagamento impresso em janela do
navegador - sem CNPJ, sem endereço, sem número, sem guarda (a janela some e a 2ª via
depende de a conta ainda existir intacta no banco). As migrações 19/26 anonymizam/excluem
pedidos com o tempo, então reconstruir um recibo antigo é impossível hoje.

As seções **Fechamento & pagamentos** (`src/Closing.tsx`) e **Financeiro & análise**
(`src/Finance.tsx`) precisam virar algo que uma empresa de verdade usa. A auditoria do
produto (spec anterior: PDF do cardápio) mapeou o estado atual; este spec ataca a **peça 1
de 3** (recibo funcional → financeiro completo → módulo fiscal RTC), escolhida pelo dono
como ponto de partida.

Decisão de fundo já validada: o caminho fiscal do produto terá **três modos** (cálculo
local com os códigos da ReceitaFederal · parceiro transmite · auto-emissão), configurável
por dono e por plano - mas isto é a **peça 3**. Aqui se constrói a base de "documento
emitido e guardado" (numeração, snapshot, PDF, 2ª via) que o fiscal reusa.

## Objetivo

Todo recebimento gera, automaticamente, um **recibo numerado e guardado**, com dados do
emitente, emitível e reimprimível nos três formatos (térmico 58/80 mm, PDF A4,
compartilhar) a qualquer momento - do Fechamento (para o caixa) e do Financeiro (para o
dono).

## Fora de escopo (v1)

- Nota fiscal / NFS-e / cupom fiscal / DANFSe (peça 3).
- Despesas, exportações CSV/DRE, período custom (peça 2).
- Pagamentos de delivery (`delivery_confirm_payment`) - não passam por contas (`bills`).
- Estorno/cancelamento de recibo (recibo é imutável; correção é um novo recibo).
- Gating por plano: liberado para **todos os planos** (operação básica); "ajustar por
  plano" entra nas peças 2/3.

## Decisões de produto (validadas)

1. **Identidade:** config completa de emitente - razão social, CNPJ/CPF, endereço
   completo, IE opcional (o endereço público do restaurante pode não ser o fiscal).
2. **Emissão:** automática, **por recebimento** - cada `closeBill`/`registerPayment`
   emite um recibo com o valor recebido naquele momento ("recebi a quantia de…").
   Numeração sequencial estável por restaurante.
3. **Formatos:** térmico 58/80 mm (já existe, evoluído) + **PDF A4** novo +
   **compartilhar** (Web Share API, fallback download).
4. **2ª via:** aba **"Recibos"** no Fechamento (caixa + dono/gerente) + botão "Recibo"
   na lista de contas do Financeiro. O caixa não acessa o Financeiro - por isso a aba
   fica no Fechamento.
5. **Abordagem:** tabela `receipts` com **snapshot jsonb imutável** (Abordagem A do
   design; rejeitadas: numerar sobre `payment_transactions`, tabela `documents`
   genérica).

## Arquitetura

### 1. Dados do emitente - `restaurants.issuer` (jsonb)

Mesmo padrão do `restaurants.theme`: coluna jsonb + normalizador com whitelist.

```ts
type Issuer = {
  razaoSocial: string; docType: "cnpj" | "cpf"; documento: string; ie: string;
  rua: string; numero: string; complemento: string; bairro: string;
  cep: string; cidade: string; uf: string; telefone: string;
};
normalizeIssuer(raw: unknown): Issuer;   // defaults "", docType default "cnpj"
isValidDocumento(docType, documento): boolean;  // dígitos verificadores CNPJ/CPF
formatDocumento / formatCep: masks para UI
```

- **UI:** card **"Dados do emitente (recibo)"** nas Configurações do Manager
  (`src/Operations.tsx`), logo abaixo do card de formas de pagamento, com **preview ao
  vivo** do cabeçalho do recibo. Save pela já existente mutação de restaurante
  (padrão `saveProfile`/`update` do `realdata.ts`).
- Sem emitente: recibo sai com o nome do restaurante + aviso "configure os dados do
  emitente" - **nunca bloqueia** pagamento nem emissão.

### 2. Tabela `receipts` + numeração (migration `41_recibos_emitente.sql`)

```sql
alter table public.restaurants
  add column if not exists issuer      jsonb not null default '{}'::jsonb,
  add column if not exists receipt_seq integer not null default 0;

create table if not exists public.receipts (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  bill_id       uuid references public.bills (id) on delete set null,
  number        integer not null,
  amount        numeric(12,2) not null,
  issued_by     uuid references public.profiles (id) on delete set null,
  payload       jsonb not null,          -- snapshot imutável do recibo
  created_at    timestamptz not null default now(),
  unique (restaurant_id, number)
);
create index if not exists receipts_restaurant_created_idx
  on public.receipts (restaurant_id, created_at desc);
create index if not exists receipts_bill_idx on public.receipts (bill_id);
```

- **Numeração:** RPC `private.issue_receipt(p_bill_id uuid, p_amount numeric, p_payload jsonb)`
  - no molde das demais RPCs da casa (`security definer` + `set search_path = public,
  pg_temp` + retorno `jsonb {ok, error, …}`, migração 14 §7): valida que o chamador é
  membro do restaurante da conta → `update restaurants set receipt_seq = receipt_seq + 1
  where id = … returning receipt_seq` (lock de linha, atômico) → `insert into receipts
  (…)` → `{ok: true, id, number}`. `restaurant_id` é derivado da conta (não é
  parâmetro). Lacunas de número são aceitas (padrão de nota).
- **RLS:** leitura apenas para membros do restaurante (mesmo `EXISTS` em
  `restaurant_members` usado nas demais tabelas); **sem policy de escrita** para o
  cliente - insert só pela RPC. Recibo não tem delete/UPDATE (imutável).
- **Teste pgTAP** em `supabase/tests/25_recibos.sql`: numeração sequencial (duas
  emissões → 1, 2), membro externo negado, `unique(restaurant_id, number)` segura
  duplicidade. Roda no job `db-tests` do CI (`pnpm test:db` local exige Docker).

### 3. Snapshot do recibo - `ReceiptPayload` (jsonb)

Montado no cliente **depois** do pagamento, com os helpers já existentes
(`fetchBillDetail`/`fetchBillItems`/`fetchBillPayments`) + `issuer` lido do restaurante.
O payload jsonb **é** o `ReceiptData` de `src/lib/receipt.ts` - um tipo só para guardar
e renderizar (térmico e A4 partem do mesmo objeto):

```ts
type ReceiptData = {
  restaurantName: string; issuer?: Issuer | null; number?: number | null;
  table: number | null; person?: string | null; billId?: string;
  closedAt: string; items: ReceiptItem[];
  subtotal: number; serviceFee: number; discount: number; tip: number;
  total: number; paid: number; remaining?: number | null;
  payments: ReceiptPayment[];              // { method, amount }
  change?: number; notes?: string | null;
};
```

`number` e o momento da emissão **não** vão no payload: a coluna `number` e
`created_at` são a fonte (o número sai da RPC; a leitura junta payload + colunas).

`paid`/`remaining` refletem o estado **após** este recebimento (parcelas parciais geram
recibo do valor recebido, com saldo restante visível). Snapshot é lido tal e qual na
reimpressão - imune a anonimização/exclusão futura (migrações 19/26) e a mudanças de
produto. **LGPD:** o payload é dado do restaurante e cai em cascata com ele (migração 26);
a anonimização de pedidos não toca no recibo - esse é justamente o propósito do snapshot.

### 4. Emissão automática - camada de pagamento (`src/lib/realdata.ts`)

- Após sucesso em **`closeBill`** e **`registerPayment`**, chamada **best-effort** a
  `issueReceipt(billId, amount)` (novo): monta payload → chama a RPC → devolve
  `{ id, number }`.
- Assinaturas atuais ganham retorno opcional `receipt?: { id: string; number: number }`
  e `receiptFailed?: boolean` (falha na emissão **nunca** derruba o pagamento).
- Cobertura automática: Fechamento, Caixa (`Cashier` usa os mesmos handlers do App) e
  autofechamento do cliente (`Customer` chama `closeBill` direto) - um único ponto de
  emissão, sem duplicar UI.
- **Recuperação:** se `receiptFailed`, a tela pós-pagamento mostra toast
  *"Pagamento registrado, mas o recibo não pôde ser emitido"* e o botão vira
  **"Emitir recibo"** (mesma `issueReceipt`, retry manual). No Financeiro, conta sem
  recibo mostra "Emitir recibo" (também cobre contas antigas, anteriores a esta feature).

### 5. Documentos - `src/lib/receipt.ts`

- **Térmico** (`buildReceipt` evoluído): cabeçalho com emitente (razão social, doc,
  endereço), `RECIBO nº 000123` (6 dígitos), corpo atual (itens, totais, pagamentos,
  troco), rodapé com local/data, linha de assinatura e aviso
  **"Documento sem valor fiscal"**. Largura 58/80 mm: deixa de ser estado local →
  reusa `restaurants.print_settings.paperWidth` (migração 10 - já persistido,
  normalizado por `normalizePrintSettings` e editável no app): o rolo da
  impressora térmica é um só, KDS e recibo compartilham a largura.
- **PDF A4** (`buildReceiptA4`, jsPDF - mesmo motor do `menuPdf.ts`): timbrado do
  emitente no topo (razão social em bold, doc, endereço, fone), filete, `RECIBO nº`
  destacado, bloco "Recebi de: {cliente} - Mesa {n}", tabela de itens, resumo
  (subtotal/taxa/desconto/gorjeta/total/pago/saldo), lista de pagamentos com método e
  troco, frase de quitação, data/local + linha de assinatura, rodapé com emitente e
  aviso fiscal. Formato de moeda pt-BR reaproveitado do projeto.
- **Compartilhar** (`shareReceiptPdf(pdf, filename)`): `navigator.share` com `File`
  quando `canShare({files})`; senão download do PDF. Nunca lança.
- **Preview:** os três formatos partem do MESMO payload; o modal de preview renderiza a
  versão térmica em tela e oferece os três botões.

### 6. UI

- **`Closing.tsx` - 3ª aba "Recibos"** (`TAB_LABELS` ganha `recibos`):
  `ReceiptsTab` com busca (nº, cliente, mesa), filtro de período (hoje/7/30 dias,
  padrão do Financeiro), lista vinda de nova `fetchReceipts(restaurantId)` (select
  direto na tabela - o snapshot já traz tudo, sem join), ações por linha **Térmico ·
  PDF · Compartilhar** e modal de preview. Empty state educativo.
- **Tela pós-pagamento** (`BillDrawer`): mostra `RECIBO nº X emitido` + os 3 botões
  (substitui o seletor de largura solto; largura vem da preferência persistida).
- **`Finance.tsx` - lista "Contas do período":** o botão "Recibo" existente passa a
  abrir o recibo **guardado** (`fetchReceiptByBill`); sem recibo → "Emitir recibo"
  (emissão sob demanda) e então abre. Mesmo modal de preview.
- Perfis: aba Recibos herda o acesso do Fechamento (caixa + dono/gerente); emissão
  manual no Financeiro é dono/gerente (escopo da área).

## Dados / banco (resumo)

| Mudança | Onde |
| --- | --- |
| `restaurants.issuer` jsonb + `restaurants.receipt_seq` int | migration 41 |
| tabela `receipts` + índices + RLS | migration 41 |
| RPC `private.issue_receipt` | migration 41 |
| teste pgTAP `supabase/tests/25_recibos.sql` | migration 41 |

## Tratamento de erros e degradação

| Cenário | Comportamento |
| --- | --- |
| RPC de emissão falha (rede/RLS) | Pagamento segue; `receiptFailed` → toast + botão "Emitir recibo". |
| Emitente não configurado | Recibo sai com nome do restaurante + aviso; nunca bloqueia. |
| `fetchBill*` falha no meio da montagem do payload | Best-effort: mesmo resultado da tabela acima. |
| Web Share indisponível (desktop) | Download do PDF + aviso. |
| Conta apagada/anonimizada depois | `bill_id` pode virar `null`; a 2ª via usa o snapshot. |
| Sem canvas/JS desabilitado | Térmico e A4 são vetoriais (HTML/jsPDF) - não dependem de canvas. |
| Emissão simultânea (dois caixas) | Lock de linha no `receipt_seq` + `unique(restaurant_id, number)`; falha → caminho de recuperação. |

## Testes

- **`src/lib/receipt.test.ts` (estendido):** cabeçalho com emitente, nº formatado
  (6 dígitos), aviso "sem valor fiscal", recibo sem emitente (fallback), parcela parcial
  (paid/remaining).
- **`src/lib/receiptA4.test.ts` (novo):** gera jsPDF headless sem lançar (padrão
  `menuPdf.test.ts`), número presente, sem emitente também não lança.
- **`src/lib/realdata.test.ts` (estendido):** `issueReceipt` monta payload e chama a
  RPC; falha da RPC devolve `receiptFailed` sem lançar.
- **`src/Closing.test.tsx` (novo):** renderiza a aba "Recibos" e o pós-pagamento com o
  número do recibo (mock dos handlers).
- **`supabase/tests/25_recibos.sql` (pgTAP, CI `db-tests`):** ver itens em Arquitetura §2.
- **Verificação manual:** emitir pagamento no dev server → recibo numerado no Fechamento
  → 3 formatos → reimpressão no Financeiro → emitente configurado refletido no preview.

## Critérios de aceite

1. Todo pagamento (fechação ou parcela) emite recibo numerado automaticamente; falha de
   emissão nunca quebra o pagamento e tem recuperação por botão.
2. Recibo traz emitente completo, nº sequencial estável, itens, pagamentos, troco,
   saldo restante (parcial) e aviso de documento sem valor fiscal.
3. 2ª via disponível nos 3 formatos na aba Recibos do Fechamento e pela lista do
   Financeiro - inclusive para contas antigas (emissão sob demanda) e após exclusão/anonimização
   de pedidos (snapshot).
4. Config de emitente com preview ao vivo; sem config, degradação elegante.
5. Suíte Vitest verde (incl. testes novos), `pnpm typecheck` limpo, `pnpm format` sem
   diffs, pgTAP verde no CI.

## Follow-ups (não agora)

- **Peça 2 - Financeiro completo:** período custom, export CSV/PDF, despesas/custos,
  DRE simplificado, gating por plano.
- **Peça 3 - Módulo fiscal RTC:** os três modos (cálculo local com as calculadoras da
  ReceitaFederal · parceiro transmite · auto-emissão), tabela de documentos fiscais,
  tela de emissão a partir da conta/fechação, liberação por plano. O recibo passa a
  exibir o nº/protocolo da NFS-e quando existir (`ReceiptPayload` ganha campo opcional).
- Recibo de sangria/suprimento do caixa (spec do caixa, mencionada no spec do PDF).
- Integração do recibo com delivery (fora do fluxo de `bills`).
