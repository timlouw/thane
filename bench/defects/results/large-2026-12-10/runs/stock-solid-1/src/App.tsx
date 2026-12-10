import { createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { fetchProducts, watchStock, type Product } from "./api.js";

type ProductsState =
  | { status: "loading" }
  | { status: "ready"; products: Product[] }
  | { status: "error"; message: string };

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export default function App() {
  // Products list
  const [products, setProducts] = createSignal<ProductsState>({ status: "loading" });
  let productsRequest = 0;
  let alive = true;

  const loadProducts = () => {
    const request = ++productsRequest;
    setProducts({ status: "loading" });
    fetchProducts().then(
      list => {
        if (alive && request === productsRequest) setProducts({ status: "ready", products: list });
      },
      (err: unknown) => {
        if (alive && request === productsRequest) setProducts({ status: "error", message: messageOf(err) });
      }
    );
  };

  // Panel: what it shows
  const [picked, setPicked] = createSignal<Product | null>(null);
  const [stock, setStock] = createSignal<number | null>(null);
  const [updates, setUpdates] = createSignal(0);
  const [paused, setPaused] = createSignal(false);

  // The feed: plain variables, so the logic never depends on when reads catch up with writes
  let pickedId: number | null = null;
  let isPaused = false;
  let stopFeed: (() => void) | null = null;
  let feedToken = 0;

  const closeFeed = () => {
    feedToken++;
    const stop = stopFeed;
    stopFeed = null;
    stop?.();
  };

  const openFeed = (id: number) => {
    closeFeed();
    const token = ++feedToken;
    const stop = watchStock(id, figure => {
      if (token !== feedToken || pickedId !== id) return;
      setStock(figure);
      setUpdates(n => n + 1);
    });
    if (token === feedToken) stopFeed = stop;
    else stop();
  };

  const pick = (product: Product) => {
    if (pickedId === product.id) return;
    closeFeed();
    pickedId = product.id;
    isPaused = false;
    setPicked(product);
    setStock(null);
    setUpdates(0);
    setPaused(false);
    openFeed(product.id);
  };

  const close = () => {
    closeFeed();
    pickedId = null;
    isPaused = false;
    setPicked(null);
    setStock(null);
    setUpdates(0);
    setPaused(false);
  };

  const togglePause = () => {
    if (pickedId === null) return;
    if (isPaused) {
      isPaused = false;
      setPaused(false);
      openFeed(pickedId);
    } else {
      isPaused = true;
      setPaused(true);
      closeFeed();
    }
  };

  onSettled(() => {
    loadProducts();
    return () => {
      alive = false;
      closeFeed();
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

  const productsError = () => {
    const state = products();
    return state.status === "error" ? state.message : null;
  };

  const productList = () => {
    const state = products();
    return state.status === "ready" ? state.products : null;
  };

  return (
    <main>
      <section data-testid="products">
        <Switch>
          <Match when={products().status === "loading"}>
            <p>loading products</p>
          </Match>
          <Match when={productsError() !== null}>
            <p>products error: {productsError()}</p>
            <button type="button" data-testid="retry-products" onClick={() => loadProducts()}>
              retry
            </button>
          </Match>
          <Match when={productList()}>
            {list => (
              <ul>
                <For each={list()}>
                  {product => (
                    <li>
                      <button type="button" data-testid="product" onClick={() => pick(product)}>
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
            <>
              <h2>watching {product().title}</h2>
              <p data-testid="stock">{stockText()}</p>
              <p data-testid="updates">{updatesText()}</p>
              <Show when={lowStock()}>
                <span data-testid="badge">low stock</span>
              </Show>
              <div>
                <button type="button" data-testid="pause" onClick={() => togglePause()}>
                  {paused() ? "resume" : "pause"}
                </button>
                <button type="button" data-testid="close" onClick={() => close()}>
                  close
                </button>
              </div>
            </>
          )}
        </Show>
      </section>
    </main>
  );
}
