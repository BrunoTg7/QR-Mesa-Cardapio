// Migração 36: NPS passa pela RPC `private.nps_submit` (com segredo do QR) e
// `invalid_qr_key` ganha tradução amigável na sessão do cliente.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, schema, from, maybeSingle, setQueryResults } = vi.hoisted(() => {
  const maybeSingle = vi.fn();
  const rpc = vi.fn();
  const schema = vi.fn(() => ({ rpc }));
  // { data, error } POR TABELA para o fluxo de recibos (consulta bills /
  // bill_orders / payment_transactions / restaurants / receipts com shapes
  // diferentes na mesma chamada). maybeSingle consulta este mapa primeiro; sem
  // a tabela, cai no mock compartilhado controlável (preserva os testes
  // antigos — ex.: validateTableQr em restaurant_tables).
  let queryResults: Record<string, { data?: unknown; error?: unknown }> = {};
  const setQueryResults = (map: Record<string, { data?: unknown; error?: unknown }>) => {
    queryResults = map ?? {};
  };
  const from = vi.fn((table: string) => {
    const result = () => queryResults[table] ?? { data: null, error: null };
    const chain: any = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.order = () => chain;
    chain.limit = () => chain;
    chain.update = () => chain;
    chain.insert = () => chain;
    chain.delete = () => chain;
    chain.in = () => chain;
    chain.maybeSingle = () =>
      table in queryResults ? Promise.resolve(queryResults[table]) : maybeSingle();
    chain.single = () => Promise.resolve(result());
    chain.then = (resolve: (value: unknown) => void, reject: (reason: unknown) => void) =>
      Promise.resolve(result()).then(resolve, reject);
    return chain;
  });
  return { rpc, schema, from, maybeSingle, setQueryResults };
});

vi.mock("./backend", () => ({
  supabase: { schema, from },
}));

import { DEFAULT_ISSUER } from "./issuer";
import {
  closeBill,
  fetchIssuer,
  fetchReceiptByBill,
  fetchReceipts,
  fetchTvOrders,
  issueReceiptForBill,
  openTableSession,
  registerPayment,
  sessionErrorMessage,
  submitNpsRating,
  updateIssuer,
  validateTableQr,
} from "./realdata";

beforeEach(() => {
  rpc.mockReset();
  schema.mockClear();
  from.mockClear();
  maybeSingle.mockReset();
  maybeSingle.mockResolvedValue({ data: null, error: null });
  setQueryResults({});
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sessionErrorMessage", () => {
  it("traduz invalid_qr_key sem vazar o código cru", () => {
    expect(sessionErrorMessage("invalid_qr_key")).toBe(
      "QR Code inválido ou desatualizado. Peça ao garçom ou escaneie novamente o código da mesa.",
    );
  });

  it("mantém a mensagem genérica para código desconhecido", () => {
    expect(sessionErrorMessage("qualquer_coisa")).toContain(
      "Não foi possível falar com o servidor",
    );
  });
});

describe("openTableSession", () => {
  it("recusa chave malformada sem chamar o RPC", async () => {
    await expect(
      openTableSession({ slug: "loja", tableNumber: 1, qrSecret: "chave-invalida" }),
    ).resolves.toEqual({ ok: false, error: "invalid_qr_key" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("validateTableQr", () => {
  const validKey = "11111111-1111-4111-8111-111111111111";
  const wrongKey = "00000000-0000-0000-0000-000000000000";

  it("recusa chave malformada sem consultar o banco", async () => {
    await expect(validateTableQr({ tableUid: "mesa-1", qrKey: "abc" })).resolves.toBe("invalid");
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it("recusa chave diferente do segredo conhecido da mesa", async () => {
    await expect(
      validateTableQr({ tableUid: "mesa-1", qrKey: wrongKey, tableSecret: validKey }),
    ).resolves.toBe("invalid");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("aceita chave igual ao segredo conhecido da mesa", async () => {
    await expect(
      validateTableQr({ tableUid: "mesa-1", qrKey: validKey, tableSecret: validKey }),
    ).resolves.toBe("valid");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("valida chave anônima pelo RPC table_orders", async () => {
    rpc.mockResolvedValue({ data: { ok: true, orders: [] }, error: null });
    await expect(
      validateTableQr({ tableUid: "mesa-1", qrKey: validKey, tableSecret: null }),
    ).resolves.toBe("valid");
    expect(schema).toHaveBeenCalledWith("private");
    expect(rpc).toHaveBeenCalledWith("table_orders", {
      p_table_id: "mesa-1",
      p_qr_key: validKey,
    });
  });

  it("traduz a recusa invalid_qr_key do RPC", async () => {
    rpc.mockResolvedValue({ data: { ok: false, error: "invalid_qr_key" }, error: null });
    await expect(
      validateTableQr({ tableUid: "mesa-1", qrKey: wrongKey, tableSecret: null }),
    ).resolves.toBe("invalid");
  });

  it("fica fail-open quando o RPC não existe no banco", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function private.table_orders" },
    });
    await expect(
      validateTableQr({ tableUid: "mesa-1", qrKey: wrongKey, tableSecret: null }),
    ).resolves.toBe("unavailable");
  });

  it("busca o segredo da mesa quando autenticado e ainda não veio no cardápio", async () => {
    maybeSingle.mockResolvedValue({ data: { qr_secret: validKey }, error: null });
    await expect(
      validateTableQr({
        tableUid: "mesa-1",
        qrKey: wrongKey,
        tableSecret: null,
        authenticated: true,
      }),
    ).resolves.toBe("invalid");
    expect(from).toHaveBeenCalledWith("restaurant_tables");
  });
});

describe("submitNpsRating", () => {
  const input = {
    tableUid: "table-1",
    qrKey: "qr-secret",
    score: 5,
    comment: "Muito bom",
    guestName: "Maria",
  };

  it("chama a RPC nps_submit no schema private com o segredo do QR", async () => {
    rpc.mockResolvedValue({ data: { ok: true, id: "nps-1" }, error: null });

    await expect(submitNpsRating(input)).resolves.toEqual({ ok: true });
    expect(schema).toHaveBeenCalledWith("private");
    expect(rpc).toHaveBeenCalledWith("nps_submit", {
      p_table_id: "table-1",
      p_qr_key: "qr-secret",
      p_score: 5,
      p_comment: "Muito bom",
      p_guest_name: "Maria",
    });
  });

  it("sinaliza unavailable quando o banco ainda não tem a migração", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function private.nps_submit" },
    });

    await expect(submitNpsRating(input)).resolves.toEqual({ ok: false, unavailable: true });
  });

  it("devolve o código de recusa do banco (ex.: invalid_qr_key)", async () => {
    rpc.mockResolvedValue({ data: { ok: false, error: "invalid_qr_key" }, error: null });

    await expect(submitNpsRating(input)).resolves.toEqual({ ok: false, error: "invalid_qr_key" });
  });
});

describe("fetchTvOrders", () => {
  it("lê o branding da migração 37 para a TV usar a cara do restaurante", async () => {
    rpc.mockResolvedValue({
      data: {
        ok: true,
        restaurant: "Santa Terezinha",
        hold: 60,
        orders: [],
        brand: {
          logo_url: "https://cdn/logo.png",
          banner_url: "https://cdn/banner.jpg",
          theme_color: "#7a1f2b",
          theme: { font: "playfair", card: "elevated" },
          city: "São Paulo",
        },
      },
      error: null,
    });

    const result = await fetchTvOrders("tok");
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.snapshot.brand).toMatchObject({
      logoUrl: "https://cdn/logo.png",
      bannerUrl: "https://cdn/banner.jpg",
      themeColor: "#7a1f2b",
      city: "São Paulo",
      theme: { font: "playfair", card: "elevated" },
    });
  });

  it("mantém brand nulo quando a RPC antiga não devolve branding", async () => {
    rpc.mockResolvedValue({
      data: { ok: true, restaurant: "Casa", hold: 60, orders: [] },
      error: null,
    });

    const result = await fetchTvOrders("tok");
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.snapshot.brand).toBeNull();
  });
});

// Recibos funcionais (spec 2026-12-24, migração 41): emissão best-effort na
// camada de pagamento + leitura/gravação. O mock por tabela (setQueryResults)
// devolve shapes diferentes para bills/bill_orders/payment_transactions/
// restaurants/receipts na mesma chamada.
describe("recibos (spec 2026-12-24)", () => {
  const BILL_DETAIL = {
    id: "bill-1",
    restaurant_id: "rest-1",
    scope: "mesa",
    customer_name: "Maria",
    subtotal: 100,
    service_fee: 0,
    discount_amount: 0,
    tip_amount: 0,
    total: 100,
    paid_amount: 70,
    status: "aberta",
    created_at: "2026-12-24T10:00:00Z",
    table: { number: 3 },
  };
  const BILL_ITEMS = [
    { orders: { order_items: [{ name: "Burger da Casa", quantity: 2, unit_price: 38.9 }] } },
  ];
  const PAYMENTS_70 = [
    {
      method: "cash",
      status: "approved",
      amount: 70,
      received_amount: null,
      change_amount: null,
      paid_at: "2026-12-24T10:05:00Z",
    },
  ];
  const RESTAURANT = {
    name: "Casa do Pátio",
    issuer: { razaoSocial: "Casa LTDA", documento: "11.222.333/0001-81" },
  };

  const seedBillQueries = () =>
    setQueryResults({
      bills: { data: BILL_DETAIL, error: null },
      bill_orders: { data: BILL_ITEMS, error: null },
      payment_transactions: { data: PAYMENTS_70, error: null },
      restaurants: { data: RESTAURANT, error: null },
    });

  const closeBillOk = {
    data: {
      ok: true,
      bill_id: "bill-1",
      status: "quitada",
      scope: "mesa",
      subtotal: 100,
      service_fee: 0,
      discount: 0,
      tip: 0,
      total: 100,
      paid_amount: 100,
      change: 0,
    },
    error: null,
  };

  it("issueReceiptForBill monta payload com itens, pagamentos e saldo", async () => {
    seedBillQueries();
    rpc.mockResolvedValue({ data: { ok: true, id: "rec-1", number: 9 }, error: null });
    await expect(issueReceiptForBill("bill-1")).resolves.toEqual({ id: "rec-1", number: 9 });
    expect(rpc).toHaveBeenCalledWith(
      "issue_receipt",
      expect.objectContaining({ p_bill_id: "bill-1", p_amount: 70 }),
    );
    const payload = rpc.mock.calls[0][1].p_payload;
    expect(payload.items).toEqual([{ name: "Burger da Casa", quantity: 2, unitPrice: 38.9 }]);
    expect(payload.remaining).toBe(30);
    expect(payload.total).toBe(100);
    expect(payload.payments).toEqual([{ method: "cash", amount: 70 }]);
    expect(payload.issuer.razaoSocial).toBe("Casa LTDA");
  });

  it("closeBill emite recibo e devolve número", async () => {
    seedBillQueries();
    rpc
      .mockResolvedValueOnce(closeBillOk)
      .mockResolvedValueOnce({ data: { ok: true, id: "rec-1", number: 7 }, error: null });
    const result = await closeBill({
      restaurantId: "rest-1",
      tableUid: "table-1",
      scope: "mesa",
      method: "cash",
    });
    expect(result.error).toBeNull();
    expect(result.receipt).toEqual({ id: "rec-1", number: 7 });
    expect(result.receiptFailed).toBeUndefined();
  });

  it("falha em issue_receipt marca receiptFailed sem derrubar o pagamento", async () => {
    seedBillQueries();
    rpc
      .mockResolvedValueOnce(closeBillOk)
      .mockResolvedValueOnce({ data: { ok: false, error: "forbidden" }, error: null });
    const result = await closeBill({
      restaurantId: "rest-1",
      tableUid: "table-1",
      scope: "mesa",
      method: "cash",
    });
    expect(result.error).toBeNull();
    expect(result.receiptFailed).toBe(true);
    expect(result.receipt).toBeUndefined();
  });

  it("banco sem a migração 41 marca receiptFailed", async () => {
    seedBillQueries();
    rpc.mockResolvedValueOnce(closeBillOk).mockResolvedValueOnce({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function private.issue_receipt" },
    });
    const result = await closeBill({
      restaurantId: "rest-1",
      tableUid: "table-1",
      scope: "mesa",
      method: "cash",
    });
    expect(result.error).toBeNull();
    expect(result.receiptFailed).toBe(true);
  });

  it("registerPayment parcial emite recibo do valor recebido", async () => {
    setQueryResults({
      bills: { data: { ...BILL_DETAIL, paid_amount: 30 }, error: null },
      bill_orders: { data: BILL_ITEMS, error: null },
      payment_transactions: {
        data: [
          {
            method: "cash",
            status: "approved",
            amount: 30,
            received_amount: null,
            change_amount: null,
            paid_at: "2026-12-24T10:05:00Z",
          },
        ],
        error: null,
      },
      restaurants: { data: RESTAURANT, error: null },
    });
    rpc
      .mockResolvedValueOnce({
        data: {
          ok: true,
          bill_id: "bill-1",
          status: "aberta",
          scope: "mesa",
          subtotal: 100,
          service_fee: 0,
          discount: 0,
          tip: 0,
          total: 100,
          paid_amount: 30,
          change: 0,
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: { ok: true, id: "rec-2", number: 8 }, error: null });
    const result = await registerPayment({ billId: "bill-1", method: "cash", amount: 30 });
    expect(result.error).toBeNull();
    expect(result.receipt).toEqual({ id: "rec-2", number: 8 });
    expect(rpc).toHaveBeenCalledWith("issue_receipt", expect.objectContaining({ p_amount: 30 }));
  });

  it("fetchReceipts normaliza linhas (bill_id null preservado)", async () => {
    setQueryResults({
      receipts: {
        data: [
          {
            id: "r1",
            bill_id: null,
            number: 5,
            amount: 70,
            created_at: "2026-12-24T10:05:00Z",
            payload: {
              restaurantName: "Casa",
              total: 70,
              paid: 70,
              subtotal: 70,
              serviceFee: 0,
              discount: 0,
              tip: 0,
              items: [],
              payments: [],
            },
          },
        ],
        error: null,
      },
    });
    const rows = await fetchReceipts("rest-1");
    expect(rows).toHaveLength(1);
    expect(rows[0].billId).toBeNull();
    expect(rows[0].number).toBe(5);
    expect(rows[0].receipt.restaurantName).toBe("Casa");
    expect(rows[0].receipt.number).toBe(5); // a coluna é a fonte, não o payload
  });

  it("fetchReceiptByBill lê o recibo guardado da conta", async () => {
    setQueryResults({
      receipts: {
        data: {
          id: "r1",
          bill_id: "bill-1",
          number: 3,
          amount: 50,
          created_at: "2026-12-24T10:05:00Z",
          payload: {
            restaurantName: "Casa",
            total: 50,
            paid: 50,
            subtotal: 50,
            serviceFee: 0,
            discount: 0,
            tip: 0,
            items: [],
            payments: [],
          },
        },
        error: null,
      },
    });
    const row = await fetchReceiptByBill("bill-1");
    expect(row?.number).toBe(3);
    expect(row?.billId).toBe("bill-1");
  });

  it("fetchIssuer normaliza o jsonb do restaurante", async () => {
    setQueryResults({
      restaurants: {
        data: { issuer: { razaoSocial: "X LTDA", documento: " 11.222.333/0001-81 " } },
        error: null,
      },
    });
    const issuer = await fetchIssuer("rest-1");
    expect(issuer.razaoSocial).toBe("X LTDA");
    expect(issuer.documento).toBe("11.222.333/0001-81");
    expect(issuer.docType).toBe("cnpj");
  });

  it("updateIssuer devolve null quando ok e mensagem quando falha", async () => {
    setQueryResults({ restaurants: { error: null } });
    await expect(updateIssuer("rest-1", DEFAULT_ISSUER)).resolves.toBeNull();
    setQueryResults({ restaurants: { error: { message: "boom" } } });
    await expect(updateIssuer("rest-1", DEFAULT_ISSUER)).resolves.toBe("boom");
  });
});
