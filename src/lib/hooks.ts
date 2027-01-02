import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./backend";
import { createCoalescer } from "./coalesce";
import { groupSuggestions, type CatalogExtra, type Order, type Product, type Table } from "../data";
import type { Restaurant } from "./auth";
import {
  fetchCategories,
  fetchExtras,
  fetchOpenOrders,
  fetchOpenDeliveryOrders,
  fetchProducts,
  fetchPublicRestaurant,
  fetchSuggestions,
  fetchTableOrders,
  fetchTablePins,
  fetchTableWaiterCalls,
  fetchTables,
  fetchWaiterCalls,
  type Category,
  type TableWaiterCall,
  type WaiterCall,
} from "./realdata";

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!supabase) {
      setReady(true);
      return;
    }
    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      setReady(true);
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, value) =>
      setSession(value),
    );
    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
    };
  }, []);
  return { session, ready };
}

function subscribe(
  channelName: string,
  filter: { table: string; value: string },
  onChange: () => void,
) {
  const client = supabase;
  if (!client) return () => {};
  const channel = client
    .channel(channelName)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: filter.table,
        filter: filter.value,
      },
      onChange,
    )
    .subscribe();
  return () => {
    void client.removeChannel(channel);
  };
}

export type PublicMenuState = {
  loading: boolean;
  restaurant: Restaurant | null;
  products: Product[];
  categories: string[];
  extras: CatalogExtra[];
  tables: Table[];
  // S5: origem → ids sugeridos, já normalizados contra a lista de produtos.
  suggestions: Record<string, string[]>;
  reload: () => void;
};

export function usePublicMenu(slug: string | null): PublicMenuState {
  // S8: `loading` é derivado do slug já carregado, e não de um booleano que
  // vira true a cada bump de realtime. Antes, qualquer evento em `products`/
  // `categories`/`restaurant_tables` remontava o QrCustomer por cima e perdia
  // o carrinho do cliente no meio do pedido.
  const [loadedSlug, setLoadedSlug] = useState<string | null>(null);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [extras, setExtras] = useState<CatalogExtra[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [suggestions, setSuggestions] = useState<Record<string, string[]>>({});
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!slug || !supabase) {
      setRestaurant(null);
      setProducts([]);
      setCategories([]);
      setExtras([]);
      setTables([]);
      setSuggestions({});
      setLoadedSlug(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const found = await fetchPublicRestaurant(slug);
      if (cancelled) return;
      if (!found) {
        setRestaurant(null);
        setLoadedSlug(slug);
        return;
      }
      const [categoryRows, productRows, extraRows, tableRows, suggestionRows] = await Promise.all([
        fetchCategories(found.id),
        fetchProducts(found.id),
        fetchExtras(found.id),
        fetchTables(found.id),
        // S5 (D10): mesmo efeito versionado do cardápio - sem canal de realtime.
        fetchSuggestions(found.id),
      ]);
      if (cancelled) return;
      setRestaurant(found);
      setCategories(categoryRows.map((category) => category.name));
      setProducts(productRows);
      setExtras(extraRows);
      setTables(tableRows);
      setSuggestions(groupSuggestions(suggestionRows, productRows));
      setLoadedSlug(slug);
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, version]);

  useEffect(() => {
    if (!slug || !restaurant) return;
    const reload = () => setVersion((value) => value + 1);
    const offProducts = subscribe(
      `menu-products:${restaurant.id}`,
      {
        table: "products",
        value: `restaurant_id=eq.${restaurant.id}`,
      },
      reload,
    );
    const offCategories = subscribe(
      `menu-categories:${restaurant.id}`,
      {
        table: "categories",
        value: `restaurant_id=eq.${restaurant.id}`,
      },
      reload,
    );
    const offTables = subscribe(
      `menu-tables:${restaurant.id}`,
      {
        table: "restaurant_tables",
        value: `restaurant_id=eq.${restaurant.id}`,
      },
      reload,
    );
    return () => {
      offProducts();
      offCategories();
      offTables();
    };
  }, [slug, restaurant]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  // Só carrega na primeira leitura do slug: reload de realtime atualiza os
  // dados por baixo sem desmontar a rota do QR.
  const loading = Boolean(slug) && loadedSlug !== slug;
  return { loading, restaurant, products, categories, extras, tables, suggestions, reload };
}

export function useTableOrders(tableUid: string | null, qrKey: string | null = null) {
  const [orders, setOrders] = useState<Order[]>([]);
  // Mesma derivação do usePublicMenu: um pedido novo na mesa não pode marcar
  // "carregando" e travar o fecho da comanda no QrCustomer.
  const [loadedUid, setLoadedUid] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!tableUid || !supabase) {
      setOrders([]);
      setLoadedUid(null);
      return;
    }
    let cancelled = false;
    void fetchTableOrders(tableUid, qrKey).then((rows) => {
      if (cancelled) return;
      setOrders(rows);
      setLoadedUid(tableUid);
    });
    return () => {
      cancelled = true;
    };
  }, [tableUid, qrKey, version]);

  useEffect(() => {
    if (!tableUid) return;
    return subscribe(
      `table-orders:${tableUid}`,
      {
        table: "orders",
        value: `table_id=eq.${tableUid}`,
      },
      () => setVersion((value) => value + 1),
    );
  }, [tableUid]);

  // D-6 (migração 20): com a leitura amarrada ao segredo, o anon não recebe
  // mais eventos de postgres_changes (RLS corta o canal) - o polling de 10 s
  // mantém o status do aparelho do cliente vivo sem depender do Realtime.
  useEffect(() => {
    if (!tableUid) return;
    const id = window.setInterval(() => setVersion((value) => value + 1), 10000);
    return () => window.clearInterval(id);
  }, [tableUid]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const loading = Boolean(tableUid) && loadedUid !== tableUid;
  return { orders, loading, reload };
}

// Fase 4 (S10): confirmação de pagamento vinda do gateway - o webhook só
// publica em payment_transactions depois de aprovar (e o canal restringe o
// evento à própria mesa), então aqui vale qualquer mudança na tabela.
export function useTablePayments(tableUid: string | null, onApproved: () => void) {
  useEffect(() => {
    if (!tableUid) return;
    return subscribe(
      `table-payments:${tableUid}`,
      {
        table: "payment_transactions",
        value: `table_id=eq.${tableUid}`,
      },
      onApproved,
    );
  }, [tableUid, onApproved]);

  // D-6 (migração 20): o canal Realtime não entrega eventos de
  // payment_transactions para anon (sem policy de leitura), então o PWA
  // confere a conta em polling de 8 s enquanto a tela de pagamento está
  // aberta - é o mesmo refetch do callback, idempotente.
  const callbackRef = useRef(onApproved);
  callbackRef.current = onApproved;
  useEffect(() => {
    if (!tableUid) return;
    const id = window.setInterval(() => callbackRef.current(), 8000);
    return () => window.clearInterval(id);
  }, [tableUid]);
}

// Fase 1 (item 3): status das chamadas de garçom/conta da própria mesa no
// cardápio, em polling de 10 s (mesmo desenho do useTableOrders: o anon não
// recebe Realtime da tabela, sem grant de select). `available = false` enquanto
// o banco não responder a RPC (migração 29 ausente ou mesa recusada) - aí o
// cardápio esconde os botões em vez de mostrar algo que sempre falharia.
export function useTableWaiterCalls(tableUid: string | null, qrKey: string | null = null) {
  const [calls, setCalls] = useState<TableWaiterCall[]>([]);
  const [available, setAvailable] = useState(false);
  const [version, setVersion] = useState(0);

  // Sem o gate `!supabase`: o próprio fetchTableWaiterCalls já devolve
  // { kind: "unavailable" } quando o client é null (backend sem env), então
  // o available cai pra false do mesmo jeito - e o hook fica testável sem
  // precisar de VITE_SUPABASE_URL no ambiente (o CI sobe sem envs).
  useEffect(() => {
    if (!tableUid) {
      setCalls([]);
      setAvailable(false);
      return;
    }
    let cancelled = false;
    void fetchTableWaiterCalls(tableUid, qrKey).then((result) => {
      if (cancelled) return;
      if (result.kind === "unavailable") {
        setCalls([]);
        setAvailable(false);
        return;
      }
      // Falha de rede: mantém o último estado (não esconde o que estava lá).
      if (result.kind === "error") return;
      setCalls(result.calls);
      setAvailable(true);
    });
    return () => {
      cancelled = true;
    };
  }, [tableUid, qrKey, version]);

  useEffect(() => {
    if (!tableUid) return;
    const id = window.setInterval(() => setVersion((value) => value + 1), 10000);
    return () => window.clearInterval(id);
  }, [tableUid]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return { calls, available, reload };
}

// S10 Fase 5: toast do caixa quando o webhook aprova. Só UPDATE - o INSERT de
// uma recepção manual já tem o aviso do próprio drawer, e a confirmação
// pendente→approved do gateway sempre chega como UPDATE. O callback vai num
// ref para o canal não se inscrever de novo a cada render do caixa.
export function usePanelPayments(
  restaurantId: string | null,
  onApproved: (amount: number) => void,
) {
  const callbackRef = useRef(onApproved);
  callbackRef.current = onApproved;
  useEffect(() => {
    const client = supabase;
    if (!client || !restaurantId) return;
    const channel = client
      .channel(`panel-payments:${restaurantId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "payment_transactions",
          filter: `restaurant_id=eq.${restaurantId}`,
        },
        (payload) => {
          const row = payload.new as { status?: string; amount?: number };
          if (row.status === "approved") callbackRef.current(Number(row.amount) || 0);
        },
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [restaurantId]);
}

// Fallback do Realtime do painel (KDS/Caixa): intervalo da releitura quando a
// aba está visível. O canal Realtime continua sendo o caminho rápido.
const PANEL_FALLBACK_POLL_MS = 12_000;

// Rajada de eventos Realtime (ex.: 15 pedidos chegando juntos) vira uma única
// releitura por stream; 600 ms de espera mantém o KDS responsivo.
const PANEL_REALTIME_COALESCE_MS = 600;

export type PanelState = {
  loading: boolean;
  orders: Order[];
  deliveryOrders: Order[];
  products: Product[];
  tables: Table[];
  categories: Category[];
  extras: CatalogExtra[];
  // S5: pares de cross-sell do restaurante (o modal pré-preenche daqui).
  suggestions: Record<string, string[]>;
  // S8: PIN atual de cada mesa com sessão aberta (chave = uid da mesa). Vazio
  // quando não há sessão ou quando o banco ainda não tem a migração 11.
  pins: Record<string, string>;
  // Fase 1 (item 3): chamadas abertas de garçom/conta da loja. null = banco
  // sem a migração 29 (tabela ausente, banner some); array = lista corrente.
  waiterCalls: WaiterCall[] | null;
  dismissWaiterCall: (id: string) => void;
  reloadWaiterCalls: () => void;
  reloadOrders: () => void;
  reloadDeliveryOrders: () => void;
  reloadProducts: () => void;
  reloadTables: () => void;
  reloadCategories: () => void;
};

export function usePanelData(restaurantId: string | null): PanelState {
  const [loading, setLoading] = useState(Boolean(restaurantId));
  const [orders, setOrders] = useState<Order[]>([]);
  const [deliveryOrders, setDeliveryOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [extras, setExtras] = useState<CatalogExtra[]>([]);
  const [suggestions, setSuggestions] = useState<Record<string, string[]>>({});
  const [pins, setPins] = useState<Record<string, string>>({});
  const [waiterCalls, setWaiterCalls] = useState<WaiterCall[] | null>(null);
  const [ordersVersion, setOrdersVersion] = useState(0);
  const [deliveryOrdersVersion, setDeliveryOrdersVersion] = useState(0);
  const [productsVersion, setProductsVersion] = useState(0);
  const [tablesVersion, setTablesVersion] = useState(0);
  const [categoriesVersion, setCategoriesVersion] = useState(0);
  const [waiterVersion, setWaiterVersion] = useState(0);

  useEffect(() => {
    if (!restaurantId || !supabase) {
      setOrders([]);
      setDeliveryOrders([]);
      setProducts([]);
      setTables([]);
      setCategories([]);
      setExtras([]);
      setSuggestions({});
      setPins({});
      setWaiterCalls(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void (async () => {
      const [categoryRows, productRows, tableRows, extraRows, suggestionRows] = await Promise.all([
        fetchCategories(restaurantId),
        fetchProducts(restaurantId),
        fetchTables(restaurantId, { includeCounter: true }),
        fetchExtras(restaurantId),
        fetchSuggestions(restaurantId),
      ]);
      if (cancelled) return;
      setCategories(categoryRows);
      setProducts(productRows);
      setTables(tableRows);
      setExtras(extraRows);
      setSuggestions(groupSuggestions(suggestionRows, productRows));
      const [orderRows, deliveryOrderRows] = await Promise.all([
        fetchOpenOrders(restaurantId),
        fetchOpenDeliveryOrders(restaurantId),
      ]);
      if (cancelled) return;
      setOrders(orderRows);
      setDeliveryOrders(deliveryOrderRows);
      setPins(await fetchTablePins(uidsOf(tableRows)));
      // Fase 1 (item 3): banner do painel. Sem a migração 29 a leitura
      // devolve null e o componente simplesmente não monta.
      setWaiterCalls(await fetchWaiterCalls(restaurantId));
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  useEffect(() => {
    if (!restaurantId || !supabase) return;
    const coalescer = createCoalescer(PANEL_REALTIME_COALESCE_MS);
    const offOrders = subscribe(
      `panel-orders:${restaurantId}`,
      {
        table: "orders",
        value: `restaurant_id=eq.${restaurantId}`,
      },
      () => coalescer.schedule("orders", () => setOrdersVersion((value) => value + 1)),
    );
    const offDeliveryOrders = subscribe(
      `panel-delivery-orders:${restaurantId}`,
      {
        table: "delivery_orders",
        value: `restaurant_id=eq.${restaurantId}`,
      },
      () =>
        coalescer.schedule("deliveryOrders", () => setDeliveryOrdersVersion((value) => value + 1)),
    );
    const offProducts = subscribe(
      `panel-products:${restaurantId}`,
      {
        table: "products",
        value: `restaurant_id=eq.${restaurantId}`,
      },
      () => coalescer.schedule("products", () => setProductsVersion((value) => value + 1)),
    );
    const offTables = subscribe(
      `panel-tables:${restaurantId}`,
      {
        table: "restaurant_tables",
        value: `restaurant_id=eq.${restaurantId}`,
      },
      () => coalescer.schedule("tables", () => setTablesVersion((value) => value + 1)),
    );
    const offCategories = subscribe(
      `panel-categories:${restaurantId}`,
      {
        table: "categories",
        value: `restaurant_id=eq.${restaurantId}`,
      },
      () => coalescer.schedule("categories", () => setCategoriesVersion((value) => value + 1)),
    );
    // Fase 1 (item 3): o INSERT/UPDATE chega na hora pelo canal do painel
    // (publication da migração 29; sem tabela, simplesmente não chega nada).
    const offWaiterCalls = subscribe(
      `panel-waiter-calls:${restaurantId}`,
      {
        table: "waiter_calls",
        value: `restaurant_id=eq.${restaurantId}`,
      },
      () => coalescer.schedule("waiterCalls", () => setWaiterVersion((value) => value + 1)),
    );
    return () => {
      coalescer.clear();
      offOrders();
      offDeliveryOrders();
      offProducts();
      offTables();
      offCategories();
      offWaiterCalls();
    };
  }, [restaurantId]);

  // Fallback do Realtime: se o canal cair ou a aba do tablet hibernar, o
  // KDS/Caixa ficariam sem eventos. A cada 12s com a aba visível (e ao voltar
  // o foco/rede) relê tudo que o painel mostra. Sem aba visível não gasta
  // rede - a volta da visibilidade dispara uma leitura imediata.
  useEffect(() => {
    if (!restaurantId || !supabase) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      setOrdersVersion((value) => value + 1);
      setDeliveryOrdersVersion((value) => value + 1);
      setProductsVersion((value) => value + 1);
      setTablesVersion((value) => value + 1);
      setCategoriesVersion((value) => value + 1);
      setWaiterVersion((value) => value + 1);
    };
    const timer = window.setInterval(refresh, PANEL_FALLBACK_POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", refresh);
    };
  }, [restaurantId]);

  useEffect(() => {
    if (!restaurantId || !supabase) return;
    let cancelled = false;
    void fetchOpenOrders(restaurantId).then((rows) => {
      if (!cancelled) setOrders(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, ordersVersion]);

  useEffect(() => {
    if (!restaurantId || !supabase) return;
    let cancelled = false;
    void fetchOpenDeliveryOrders(restaurantId).then((rows: Order[]) => {
      if (!cancelled) setDeliveryOrders(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, deliveryOrdersVersion]);

  useEffect(() => {
    if (!restaurantId || !supabase) return;
    let cancelled = false;
    void Promise.all([fetchProducts(restaurantId), fetchSuggestions(restaurantId)]).then(
      ([rows, suggestionRows]) => {
        if (cancelled) return;
        setProducts(rows);
        // S5 (D10): os pares vêm junto do reload de produtos de sempre -
        // depois do save, `reloadProducts()` já traz a configuração nova.
        setSuggestions(groupSuggestions(suggestionRows, rows));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [restaurantId, productsVersion]);

  useEffect(() => {
    if (!restaurantId || !supabase) return;
    let cancelled = false;
    void fetchTables(restaurantId, { includeCounter: true }).then(async (rows) => {
      if (cancelled) return;
      setTables(rows);
      // S8: PIN de cada mesa vem junto do reload de mesas - "Liberar Mesa" e
      // "Gerar novo PIN" chamam reloadTables() e o painel já mostra o código.
      const pinRows = await fetchTablePins(uidsOf(rows));
      if (!cancelled) setPins(pinRows);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, tablesVersion]);

  useEffect(() => {
    if (!restaurantId || !supabase) return;
    let cancelled = false;
    void fetchCategories(restaurantId).then((rows) => {
      if (!cancelled) setCategories(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, categoriesVersion]);

  // Fase 1 (item 3): releitura do banner a cada evento do canal. `rows` null
  // (banco sem a migração / rede caindo) mantém o estado atual em vez de
  // apagar o que já estava na tela.
  useEffect(() => {
    if (!restaurantId || !supabase) return;
    let cancelled = false;
    void fetchWaiterCalls(restaurantId).then((rows) => {
      if (!cancelled && rows) setWaiterCalls(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, waiterVersion]);

  // Atendimento otimista: a chamada some do banner na hora (o clique é do
  // salão, a resposta da rede é lenta); se o update falhar, o reload
  // reconcilia e a linha volta.
  const dismissWaiterCall = useCallback((id: string) => {
    setWaiterCalls((rows) => (rows ? rows.filter((row) => row.id !== id) : rows));
  }, []);

  const reloadOrders = useCallback(() => setOrdersVersion((value) => value + 1), []);
  const reloadDeliveryOrders = useCallback(
    () => setDeliveryOrdersVersion((value) => value + 1),
    [],
  );
  const reloadProducts = useCallback(() => setProductsVersion((value) => value + 1), []);
  const reloadTables = useCallback(() => setTablesVersion((value) => value + 1), []);
  const reloadCategories = useCallback(() => setCategoriesVersion((value) => value + 1), []);
  const reloadWaiterCalls = useCallback(() => setWaiterVersion((value) => value + 1), []);

  return {
    loading,
    orders,
    deliveryOrders,
    products,
    tables,
    categories,
    extras,
    suggestions,
    pins,
    waiterCalls,
    dismissWaiterCall,
    reloadWaiterCalls,
    reloadOrders,
    reloadDeliveryOrders,
    reloadProducts,
    reloadTables,
    reloadCategories,
  };
}

// Uids úteis das mesas com sessão/sem sessão - as 3 chamadas de PIN usam o
// mesmo filtro (toda mesa tem uid).
function uidsOf(tables: Table[]): string[] {
  return tables.map((table) => table.uid).filter((uid): uid is string => Boolean(uid));
}
