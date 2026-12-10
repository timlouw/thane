import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { fetchProducts, watchStock, type Product } from "./api.js";

type ProductsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; products: Product[] };

export default function App() {
  // Products
  const [products, setProducts] = createSignal<ProductsState>({ status: "loading" });
  let productsRequest = 0;

  const loadProducts = () => {
    const request = ++productsRequest;
    fetchProducts().then(
      list => {
        if (request === productsRequest) setProducts({ status: "ready", products: list });
      },
      (err: unknown) => {
        if (request === productsRequest)
          setProducts({ status: "error", message: err instanceof Error ? err.message : String(err) });
      }
    );
  };

  const retryProducts = () => {
    setProducts({ status: "loading" });
    loadProducts();
  };

  loadProducts();

  const productsError = createMemo(() => {
    const p = products();
    return p.status === "error" ? p : null;
  });
  const productList = createMemo(() => {
    const p = products();
    return p.status === "ready" ? p.products : null;
  });

  // Panel
  const [selected, setSelected] = createSignal<Product | null>(null);
  const [paused, setPaused] = createSignal(false);
  const [stock, setStock] = createSignal<number | null>(null);
  const [updates, setUpdates] = createSignal(0);

  // Plain bookkeeping, so handlers never depend on when signal writes land.
  let currentId: number | null = null;
  let feedToken: object | null = null;
  let stopFeed: (() => void) | null = null;
  let received = 0;

  const closeFeed = () => {
    feedToken = null;
    const stop = stopFeed;
    stopFeed = null;
    if (stop) stop();
  };

  const openFeed = (id: number) => {
    closeFeed();
    const token = {};
    feedToken = token;
    stopFeed = watchStock(id, figure => {
      if (feedToken !== token || currentId !== id) return;
      received += 1;
      setStock(figure);
      setUpdates(received);
    });
  };

  const pick = (product: Product) => {
    if (currentId === product.id) return;
    closeFeed();
    currentId = product.id;
    received = 0;
    setSelected(product);
    setPaused(false);
    setStock(null);
    setUpdates(0);
    openFeed(product.id);
  };

  const close = () => {
    closeFeed();
    currentId = null;
    received = 0;
    setSelected(null);
    setPaused(false);
    setStock(null);
    setUpdates(0);
  };

  const togglePause = () => {
    if (currentId === null) return;
    if (stopFeed) {
      closeFeed();
      setPaused(true);
    } else {
      openFeed(currentId);
      setPaused(false);
    }
  };

  onSettled(() => () => closeFeed());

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
                <button data-testid="retry-products" onClick={retryProducts}>
                  retry
                </button>
              </div>
            )}
          </Match>
          <Match when={productList()}>
            {list => (
              <ul>
                <For each={list()}>
                  {product => (
                    <li>
                      <button data-testid="product" onClick={() => pick(product)}>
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
        <Show when={selected()} fallback={<p>pick a product</p>}>
          {product => (
            <div>
              <h2>watching {product().title}</h2>
              <p data-testid="stock">{stockText()}</p>
              <p data-testid="updates">{updatesText()}</p>
              <Show when={lowStock()}>
                <span data-testid="badge">low stock</span>
              </Show>
              <button data-testid="pause" onClick={togglePause}>
                {paused() ? "resume" : "pause"}
              </button>
              <button data-testid="close" onClick={close}>
                close
              </button>
            </div>
          )}
        </Show>
      </section>
    </main>
  );
}
