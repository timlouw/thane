import { createEffect, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { fetchProducts, watchStock, type Product } from "./api.js";

type ProductsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; items: Product[] };

function StockPanel(props: { product: Product; onClose: () => void }) {
  const [stock, setStock] = createSignal<number | null>(null);
  const [updates, setUpdates] = createSignal(0);
  const [paused, setPaused] = createSignal(false);

  // One feed while this panel shows its product and is not paused.
  createEffect(
    () => ({ id: props.product.id, paused: paused() }),
    ({ id, paused: isPaused }) => {
      if (isPaused) return;
      let open = true;
      const close = watchStock(id, figure => {
        if (!open) return;
        setStock(figure);
        setUpdates(n => n + 1);
      });
      return () => {
        open = false;
        close();
      };
    }
  );

  const stockText = () => {
    const s = stock();
    if (s === null) return "stock: …";
    if (s === 0) return "stock: sold out";
    return `stock: ${s}`;
  };
  const low = () => {
    const s = stock();
    return s !== null && s >= 1 && s <= 3;
  };

  return (
    <>
      <p>watching {props.product.title}</p>
      <p data-testid="stock">{stockText()}</p>
      <p data-testid="updates">
        {updates()} {updates() === 1 ? "update" : "updates"}
      </p>
      <Show when={low()}>
        <span data-testid="badge">low stock</span>
      </Show>
      <button data-testid="pause" onClick={() => setPaused(p => !p)}>
        {paused() ? "resume" : "pause"}
      </button>
      <button data-testid="close" onClick={() => props.onClose()}>
        close
      </button>
    </>
  );
}

export default function App() {
  const [products, setProducts] = createSignal<ProductsState>({ status: "loading" });
  const [picked, setPicked] = createSignal<Product | null>(null);
  let request = 0;

  const load = () => {
    const mine = ++request;
    setProducts({ status: "loading" });
    fetchProducts().then(
      items => {
        if (mine === request) setProducts({ status: "ready", items });
      },
      (err: unknown) => {
        if (mine === request) {
          setProducts({
            status: "error",
            message: err instanceof Error ? err.message : String(err)
          });
        }
      }
    );
  };

  onSettled(() => {
    load();
  });

  const pick = (product: Product) => {
    const current = picked();
    if (current && current.id === product.id) return;
    setPicked(product);
  };

  const readyItems = () => {
    const p = products();
    return p.status === "ready" ? p.items : null;
  };
  const errorMessage = () => {
    const p = products();
    return p.status === "error" ? p.message : null;
  };

  return (
    <main>
      <section data-testid="products">
        <Switch>
          <Match when={products().status === "loading"}>
            <p>loading products</p>
          </Match>
          <Match when={products().status === "error"}>
            <p>products error: {errorMessage()}</p>
            <button data-testid="retry-products" onClick={() => load()}>
              retry
            </button>
          </Match>
          <Match when={readyItems()}>
            {items => (
              <ul>
                <For each={items()}>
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
        <Show when={picked()} keyed fallback={<p>pick a product</p>}>
          {product => <StockPanel product={product} onClose={() => setPicked(null)} />}
        </Show>
      </section>
    </main>
  );
}
