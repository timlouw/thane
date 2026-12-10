import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { fetchProducts, watchStock, type Product } from "./api.js";

type ProductsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; items: Product[] };

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export default function App() {
  // Products
  const [products, setProducts] = createSignal<ProductsState>({ status: "loading" });
  const productsError = createMemo(() => {
    const p = products();
    return p.status === "error" ? p : null;
  });
  const productsReady = createMemo(() => {
    const p = products();
    return p.status === "ready" ? p : null;
  });
  let request = 0;

  const loadProducts = () => {
    const mine = ++request;
    setProducts({ status: "loading" });
    fetchProducts().then(
      items => {
        if (mine === request) setProducts({ status: "ready", items });
      },
      (err: unknown) => {
        if (mine === request) setProducts({ status: "error", message: messageOf(err) });
      }
    );
  };

  // Panel
  const [picked, setPicked] = createSignal<Product | null>(null);
  const [stock, setStock] = createSignal<number | null>(null);
  const [updates, setUpdates] = createSignal(0);
  const [paused, setPaused] = createSignal(false);

  // The one open feed, managed outside the reactive graph so that it is
  // closed synchronously the moment the user acts.
  let stopFeed: (() => void) | null = null;
  let currentId: number | null = null;
  let isPaused = false;

  const closeFeed = () => {
    if (stopFeed) {
      const stop = stopFeed;
      stopFeed = null;
      stop();
    }
  };

  const openFeed = (id: number) => {
    closeFeed();
    let live = true;
    const close = watchStock(id, value => {
      if (!live || currentId !== id || isPaused) return;
      setStock(value);
      setUpdates(n => n + 1);
    });
    stopFeed = () => {
      live = false;
      close();
    };
  };

  const pick = (product: Product) => {
    if (currentId === product.id) return;
    closeFeed();
    currentId = product.id;
    isPaused = false;
    setPicked(product);
    setStock(null);
    setUpdates(0);
    setPaused(false);
    openFeed(product.id);
  };

  const closePanel = () => {
    closeFeed();
    currentId = null;
    isPaused = false;
    setPicked(null);
    setStock(null);
    setUpdates(0);
    setPaused(false);
  };

  const togglePause = () => {
    if (currentId === null) return;
    if (isPaused) {
      isPaused = false;
      setPaused(false);
      openFeed(currentId);
    } else {
      isPaused = true;
      setPaused(true);
      closeFeed();
    }
  };

  onSettled(() => {
    loadProducts();
    return () => {
      closeFeed();
      currentId = null;
    };
  });

  const stockText = () => {
    const s = stock();
    if (s === null) return "stock: …";
    if (s === 0) return "stock: sold out";
    return `stock: ${s}`;
  };

  const updatesText = () => {
    const n = updates();
    return `${n} ${n === 1 ? "update" : "updates"}`;
  };

  const lowStock = () => {
    const s = stock();
    return s !== null && s >= 1 && s <= 3;
  };

  return (
    <main>
      <section data-testid="products">
        <h2>Products</h2>
        <Switch>
          <Match when={products().status === "loading"}>
            <p>loading products</p>
          </Match>
          <Match when={productsError()}>
            {err => (
              <div>
                <p>products error: {err().message}</p>
                <button type="button" data-testid="retry-products" onClick={() => loadProducts()}>
                  retry
                </button>
              </div>
            )}
          </Match>
          <Match when={productsReady()}>
            {ready => (
              <ul>
                <For each={ready().items}>
                  {product => (
                    <li>
                      <button
                        type="button"
                        data-testid="product"
                        aria-pressed={picked()?.id === product.id ? "true" : "false"}
                        onClick={() => pick(product)}
                      >
                        {product.title}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            )}
          </Match>
        </Switch>
      </section>

      <section data-testid="panel">
        <Show when={picked()} fallback={<p>pick a product</p>}>
          {product => (
            <div>
              <h2>watching {product().title}</h2>
              <p data-testid="stock">{stockText()}</p>
              <p data-testid="updates">{updatesText()}</p>
              <Show when={lowStock()}>
                <span data-testid="badge">low stock</span>
              </Show>
              <button type="button" data-testid="pause" onClick={() => togglePause()}>
                {paused() ? "resume" : "pause"}
              </button>
              <button type="button" data-testid="close" onClick={() => closePanel()}>
                close
              </button>
            </div>
          )}
        </Show>
      </section>
    </main>
  );
}
