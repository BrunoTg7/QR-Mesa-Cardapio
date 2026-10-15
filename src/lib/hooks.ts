import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./backend";
import { groupSuggestions, type Extra, type Order, type Product, type Table } from "../data";
import type { Restaurant } from "./auth";
import {
  fetchCategories,
  fetchExtras,
  fetchOpenOrders,
  fetchProducts,
  fetchPublicRestaurant,
  fetchSuggestions,
  fetchTableOrders,
  fetchTablePins,
  fetchTables,
  type Category,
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
  extras: (Extra & { id: string })[];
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
  const [extras, setExtras] = useState<(Extra & { id: string })[]>([]);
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
        // S5 (D10): mesmo efeito versionado do cardápio — sem canal de realtime.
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

export function useTableOrders(tableUid: string | null) {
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
    void fetchTableOrders(tableUid).then((rows) => {
      if (cancelled) return;
      setOrders(rows);
      setLoadedUid(tableUid);
    });
    return () => {
      cancelled = true;
    };
  }, [tableUid, version]);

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

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const loading = Boolean(tableUid) && loadedUid !== tableUid;
  return { orders, loading, reload };
}

// Fase 4 (S10): confirmação de pagamento vinda do gateway — o webhook só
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
}

// S10 Fase 5: toast do caixa quando o webhook aprova. Só UPDATE — o INSERT de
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

export type PanelState = {
  loading: boolean;
  orders: Order[];
  products: Product[];
  tables: Table[];
  categories: Category[];
  extras: (Extra & { id: string })[];
  // S5: pares de cross-sell do restaurante (o modal pré-preenche daqui).
  suggestions: Record<string, string[]>;
  // S8: PIN atual de cada mesa com sessão aberta (chave = uid da mesa). Vazio
  // quando não há sessão ou quando o banco ainda não tem a migração 11.
  pins: Record<string, string>;
  reloadOrders: () => void;
  reloadProducts: () => void;
  reloadTables: () => void;
  reloadCategories: () => void;
};

export function usePanelData(restaurantId: string | null): PanelState {
  const [loading, setLoading] = useState(Boolean(restaurantId));
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [extras, setExtras] = useState<(Extra & { id: string })[]>([]);
  const [suggestions, setSuggestions] = useState<Record<string, string[]>>({});
  const [pins, setPins] = useState<Record<string, string>>({});
  const [ordersVersion, setOrdersVersion] = useState(0);
  const [productsVersion, setProductsVersion] = useState(0);
  const [tablesVersion, setTablesVersion] = useState(0);
  const [categoriesVersion, setCategoriesVersion] = useState(0);

  useEffect(() => {
    if (!restaurantId || !supabase) {
      setOrders([]);
      setProducts([]);
      setTables([]);
      setCategories([]);
      setExtras([]);
      setSuggestions({});
      setPins({});
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void (async () => {
      const [categoryRows, productRows, tableRows, extraRows, suggestionRows] = await Promise.all([
        fetchCategories(restaurantId),
        fetchProducts(restaurantId),
        fetchTables(restaurantId),
        fetchExtras(restaurantId),
        fetchSuggestions(restaurantId),
      ]);
      if (cancelled) return;
      setCategories(categoryRows);
      setProducts(productRows);
      setTables(tableRows);
      setExtras(extraRows);
      setSuggestions(groupSuggestions(suggestionRows, productRows));
      const orderRows = await fetchOpenOrders(restaurantId);
      if (cancelled) return;
      setOrders(orderRows);
      setPins(await fetchTablePins(uidsOf(tableRows)));
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  useEffect(() => {
    if (!restaurantId || !supabase) return;
    const offOrders = subscribe(
      `panel-orders:${restaurantId}`,
      {
        table: "orders",
        value: `restaurant_id=eq.${restaurantId}`,
      },
      () => setOrdersVersion((value) => value + 1),
    );
    const offProducts = subscribe(
      `panel-products:${restaurantId}`,
      {
        table: "products",
        value: `restaurant_id=eq.${restaurantId}`,
      },
      () => setProductsVersion((value) => value + 1),
    );
    const offTables = subscribe(
      `panel-tables:${restaurantId}`,
      {
        table: "restaurant_tables",
        value: `restaurant_id=eq.${restaurantId}`,
      },
      () => setTablesVersion((value) => value + 1),
    );
    const offCategories = subscribe(
      `panel-categories:${restaurantId}`,
      {
        table: "categories",
        value: `restaurant_id=eq.${restaurantId}`,
      },
      () => setCategoriesVersion((value) => value + 1),
    );
    return () => {
      offOrders();
      offProducts();
      offTables();
      offCategories();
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
    void Promise.all([fetchProducts(restaurantId), fetchSuggestions(restaurantId)]).then(
      ([rows, suggestionRows]) => {
        if (cancelled) return;
        setProducts(rows);
        // S5 (D10): os pares vêm junto do reload de produtos de sempre —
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
    void fetchTables(restaurantId).then(async (rows) => {
      if (cancelled) return;
      setTables(rows);
      // S8: PIN de cada mesa vem junto do reload de mesas — "Liberar Mesa" e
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

  const reloadOrders = useCallback(() => setOrdersVersion((value) => value + 1), []);
  const reloadProducts = useCallback(() => setProductsVersion((value) => value + 1), []);
  const reloadTables = useCallback(() => setTablesVersion((value) => value + 1), []);
  const reloadCategories = useCallback(() => setCategoriesVersion((value) => value + 1), []);

  return {
    loading,
    orders,
    products,
    tables,
    categories,
    extras,
    suggestions,
    pins,
    reloadOrders,
    reloadProducts,
    reloadTables,
    reloadCategories,
  };
}

// Uids úteis das mesas com sessão/sem sessão — as 3 chamadas de PIN usam o
// mesmo filtro (toda mesa tem uid).
function uidsOf(tables: Table[]): string[] {
  return tables.map((table) => table.uid).filter((uid): uid is string => Boolean(uid));
}
