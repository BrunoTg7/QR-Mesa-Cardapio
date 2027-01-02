import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Table } from "../data";

const { rpc, schema, from, state } = vi.hoisted(() => {
  const state = {
    fetchRows: [] as Record<string, unknown>[],
    failCounterQuery: false,
    fields: [] as string[],
    deletes: [] as unknown[][],
    inserts: [] as Record<string, unknown>[],
    updates: [] as Record<string, unknown>[],
  };
  const rpc = vi.fn();
  const schema = vi.fn(() => ({ rpc }));
  const from = vi.fn((table: string) => {
    let fields = "";
    let ordered = false;
    const result = () => {
      if (table !== "restaurant_tables") return { data: null, error: null };
      if (ordered) {
        if (state.failCounterQuery && fields.includes("is_counter")) {
          return {
            data: null,
            error: { code: "42703", message: 'column "is_counter" does not exist' },
          };
        }
        return {
          data: state.fetchRows.map((row) => {
            if (fields.includes("is_counter")) return row;
            const { is_counter: _ignored, ...rest } = row;
            return rest;
          }),
          error: null,
        };
      }
      return { data: null, error: null };
    };
    const chain: Record<string, unknown> = {
      select: (value: string) => {
        fields = value;
        state.fields.push(value);
        return chain;
      },
      eq: () => chain,
      order: () => {
        ordered = true;
        return chain;
      },
      limit: () => chain,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      single: () => Promise.resolve({ data: null, error: null }),
      update: (row: Record<string, unknown>) => {
        state.updates.push(row);
        return chain;
      },
      insert: (row: Record<string, unknown>) => {
        state.inserts.push(row);
        return chain;
      },
      delete: () => chain,
      in: (_column: string, values: unknown[]) => {
        state.deletes.push(values);
        return chain;
      },
      then: (resolve: (value: unknown) => void, reject?: (reason: unknown) => void) =>
        Promise.resolve(result()).then(resolve, reject),
      catch: (reject: (reason: unknown) => void) => Promise.resolve(result()).catch(reject),
    };
    return chain;
  });
  return { rpc, schema, from, state };
});

vi.mock("./backend", () => ({
  supabase: { schema, from },
}));

import { counterSale, fetchTables, syncTables } from "./realdata";

beforeEach(() => {
  rpc.mockReset();
  schema.mockClear();
  from.mockClear();
  state.fetchRows = [];
  state.failCounterQuery = false;
  state.fields = [];
  state.deletes = [];
  state.inserts = [];
  state.updates = [];
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const physical: Table = { id: 1, uid: "table-1", seats: 4, location: "Salão", active: true };
const counter: Table = {
  id: 0,
  uid: "counter-1",
  seats: 1,
  location: "Balcão",
  active: true,
  isCounter: true,
};

describe("fetchTables - separação da mesa de balcão", () => {
  it("por padrão seleciona is_counter e filtra o balcão (mesmo para membro)", async () => {
    state.fetchRows = [
      {
        id: "counter-1",
        number: 0,
        seats: 1,
        location: "Balcão",
        active: true,
        is_counter: true,
      },
      { id: "table-1", number: 1, seats: 4, location: "Salão", active: true, is_counter: false },
    ];
    const rows = await fetchTables("r1");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 1, uid: "table-1", isCounter: false });
    expect(state.fields[0]).toContain("is_counter");
  });

  it("com includeCounter devolve a linha técnica marcada", async () => {
    state.fetchRows = [
      {
        id: "counter-1",
        number: 0,
        seats: 1,
        location: "Balcão",
        active: true,
        is_counter: true,
      },
      { id: "table-1", number: 1, seats: 4, location: "Salão", active: true, is_counter: false },
    ];
    const rows = await fetchTables("r1", { includeCounter: true });
    expect(state.fields[0]).toContain("is_counter");
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.isCounter)).toMatchObject({ id: 0, uid: "counter-1" });
  });

  it("sem a migração 47 cai no select antigo sem quebrar", async () => {
    state.failCounterQuery = true;
    state.fetchRows = [
      { id: "table-1", number: 1, seats: 4, location: "Salão", active: true },
    ];
    const rows = await fetchTables("r1", { includeCounter: true });
    expect(rows).toEqual([
      expect.objectContaining({ id: 1, uid: "table-1", isCounter: false }),
    ]);
  });
});

describe("syncTables - balcão invisível ao editor", () => {
  it("não apaga/edita a linha técnica mesmo vinda em current", async () => {
    await expect(
      syncTables([{ ...physical, seats: 6 }], {
        restaurantId: "r1",
        current: [physical, counter],
        plan: "profissional",
      }),
    ).resolves.toBeNull();
    expect(state.deletes).toHaveLength(0);
    expect(state.updates).toEqual([expect.objectContaining({ seats: 6 })]);
  });

  it("ignora o balcão mesmo se vier na lista de destino", async () => {
    await expect(
      syncTables([{ ...physical, seats: 6 }, { ...counter, seats: 2 }], {
        restaurantId: "r1",
        current: [physical, counter],
        plan: "profissional",
      }),
    ).resolves.toBeNull();
    expect(state.deletes).toEqual([]);
    expect(state.inserts).toEqual([]);
    expect(state.updates).toEqual([expect.objectContaining({ seats: 6 })]);

    state.updates = [];
    await expect(
      syncTables([physical, { ...counter, id: 99 }], {
        restaurantId: "r1",
        current: [physical],
        plan: "profissional",
      }),
    ).resolves.toBeNull();
    expect(state.inserts).toEqual([]);
    expect(state.updates).toEqual([]);
  });
});

describe("counterSale - RPC atômica", () => {
  const items = [{ product_id: "p-water", quantity: 1 }];

  it("chama private.counter_sale com itens, pagamento, troco e idempotência", async () => {
    rpc.mockResolvedValue({
      data: {
        ok: true,
        bill_id: "bill-1",
        status: "quitada",
        scope: "mesa",
        customer_name: "Balcão",
        subtotal: 6,
        service_fee: 0,
        discount: 0,
        tip: 0,
        total: 6,
        paid_amount: 6,
        change: 2,
        order_id: "order-1",
      },
      error: null,
    });

    const result = await counterSale({
      restaurantId: "r1",
      items,
      method: "cash",
      received: 8,
      idempotencyKey: "idem-123",
    });

    expect(schema).toHaveBeenCalledWith("private");
    expect(rpc).toHaveBeenCalledWith("counter_sale", {
      p_restaurant_id: "r1",
      p_items: items,
      p_method: "cash",
      p_received: 8,
      p_idem: "idem-123",
      p_customer_name: "Balcão",
      p_integration: null,
    });
    expect(result.error).toBeNull();
    expect(result.bill).toMatchObject({ billId: "bill-1", total: 6, serviceFee: 0 });
    expect(result.change).toBe(2);
    expect(result.orderId).toBe("order-1");
    expect(result.receiptFailed).toBe(true);
  });

  it("traduz erro de negócio do servidor", async () => {
    rpc.mockResolvedValue({ data: { ok: false, error: "counter_busy" }, error: null });
    const result = await counterSale({
      restaurantId: "r1",
      items,
      method: "cash",
      idempotencyKey: "idem-2",
    });
    expect(result.error).toMatch(/venda em aberto no balcão/i);
    expect(result.unavailable).toBeUndefined();
  });

  it("marca indisponível com aviso da migração 47 quando a RPC não existe", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function private.counter_sale" },
    });
    const result = await counterSale({
      restaurantId: "r1",
      items,
      method: "cash",
      idempotencyKey: "idem-3",
    });
    expect(result.unavailable).toBe(true);
    expect(result.error).toContain("migração 47");
  });
});
