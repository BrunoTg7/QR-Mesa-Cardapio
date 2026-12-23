import { afterEach, describe, expect, it, vi } from "vitest";
import { createCoalescer } from "./coalesce";

afterEach(() => {
  vi.useRealTimers();
});

describe("createCoalescer", () => {
  it("agrupa vários eventos da mesma chave em uma única execução", () => {
    vi.useFakeTimers();
    const coalescer = createCoalescer(600);
    const run = vi.fn();

    coalescer.schedule("orders", run);
    coalescer.schedule("orders", run);
    coalescer.schedule("orders", run);
    expect(run).not.toHaveBeenCalled();

    vi.advanceTimersByTime(599);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("não adia a execução com eventos contínuos e libera a chave depois", () => {
    vi.useFakeTimers();
    const coalescer = createCoalescer(600);
    const run = vi.fn();

    coalescer.schedule("orders", run);
    vi.advanceTimersByTime(300);
    coalescer.schedule("orders", run);
    vi.advanceTimersByTime(300);
    expect(run).toHaveBeenCalledTimes(1);

    coalescer.schedule("orders", run);
    vi.advanceTimersByTime(600);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("separa chaves diferentes e limpa timers pendentes", () => {
    vi.useFakeTimers();
    const coalescer = createCoalescer(600);
    const orders = vi.fn();
    const tables = vi.fn();

    coalescer.schedule("orders", orders);
    coalescer.schedule("tables", tables);
    vi.advanceTimersByTime(600);
    expect(orders).toHaveBeenCalledTimes(1);
    expect(tables).toHaveBeenCalledTimes(1);

    coalescer.schedule("orders", orders);
    coalescer.clear();
    vi.advanceTimersByTime(600);
    expect(orders).toHaveBeenCalledTimes(1);
  });
});
