import { createEffect, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { fetchProducts, watchStock, type Product } from "./api.js";

type Products =
  | { status: "loading" }
  | { status: "failed"; message: string }
  | { status: "ready"; list: Product[] };

export default function App() {
  const [products, setProducts] = createSignal<Products>({ status: "loading" });
  const [picked, setPicked] = createSignal<Product | null>(null);

  const load = () => {
    setProducts({ status: "loading" });
    fetchProducts().then(
      (list) => setProducts({ status: "ready", list }),
      (error: unknown) =>
        setProducts({
          status: "failed",
          message: error instanceof Error ? error.message : String(error),
        }),
    );
  };
  onSettled(load);

  const failure = () => {
    const state = products();
    return state.status === "failed" ? state : undefined;
  };
  const list = () => {
    const state = products();
    return state.status === "ready" ? state.list : undefined;
  };

  return (
    <main>
      <div data-testid="products">
        <Switch fallback={<p>loading products</p>}>
          <Match when={failure()}>
            {(state) => (
              <>
                <p>products error: {state().message}</p>
                <button data-testid="retry-products" onClick={load}>
                  retry
                </button>
              </>
            )}
          </Match>
          <Match when={list()}>
            {(items) => (
              <ul>
                <For each={items()}>
                  {(product) => (
                    <li>
                      <button data-testid="product" onClick={() => setPicked(product)}>
                        {product.title}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            )}
          </Match>
        </Switch>
      </div>
      <section data-testid="panel">
        {/* keyed: each pick of another product gets a fresh panel and fresh state */}
        <Show when={picked()} keyed fallback={<p>pick a product</p>}>
          {(product) => <Panel product={product} onClose={() => setPicked(null)} />}
        </Show>
      </section>
    </main>
  );
}

function Panel(props: { product: Product; onClose: () => void }) {
  const [figures, setFigures] = createSignal<{ stock: number | null; updates: number }>({
    stock: null,
    updates: 0,
  });
  const [paused, setPaused] = createSignal(false);

  // The one feed: the cleanup closes it on pause, on close and on picking another product.
  createEffect(
    () => (paused() ? null : props.product.id),
    (id) => {
      if (id === null) return;
      return watchStock(id, (stock) =>
        setFigures((previous) => ({ stock, updates: previous.updates + 1 })),
      );
    },
  );

  const stockText = () => {
    const { stock } = figures();
    if (stock === null) return "…";
    return stock === 0 ? "sold out" : String(stock);
  };
  const low = () => {
    const { stock } = figures();
    return stock !== null && stock >= 1 && stock <= 3;
  };

  return (
    <>
      <h2>watching {props.product.title}</h2>
      <p data-testid="stock">stock: {stockText()}</p>
      <p data-testid="updates">
        {figures().updates} {figures().updates === 1 ? "update" : "updates"}
      </p>
      <Show when={low()}>
        <p data-testid="badge">low stock</p>
      </Show>
      <button data-testid="pause" onClick={() => setPaused((value) => !value)}>
        {paused() ? "resume" : "pause"}
      </button>
      <button data-testid="close" onClick={() => props.onClose()}>
        close
      </button>
    </>
  );
}
