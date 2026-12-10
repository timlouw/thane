import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { fetchProducts, watchStock } from "./api.js";

type Product = { id: number; title: string };

type Products =
  | { status: "loading" }
  | { status: "ok"; list: Product[] }
  | { status: "error"; message: string };

type Figure = { id: number; stock: number; updates: number };

export default function App() {
  // Products: the list, or why it is not there; a retry or an older answer never overrides a newer ask
  const [products, setProducts] = createSignal<Products>({ status: "loading" });
  let asks = 0;
  const loadProducts = () => {
    const ask = ++asks;
    setProducts({ status: "loading" });
    fetchProducts().then(
      (list) => {
        if (ask === asks) setProducts({ status: "ok", list });
      },
      (err: unknown) => {
        if (ask === asks) {
          setProducts({ status: "error", message: err instanceof Error ? err.message : String(err) });
        }
      },
    );
  };
  onSettled(() => {
    loadProducts();
  });

  const productList = () => {
    const p = products();
    return p.status === "ok" ? p.list : [];
  };
  const loadingText = () => products().status === "loading";
  const errorText = () => {
    const p = products();
    return p.status === "error" ? `products error: ${p.message}` : null;
  };

  // Panel: the picked product, whether its feed is paused, and the latest figure with the product it belongs to
  const [picked, setPicked] = createSignal<Product | null>(null);
  const [paused, setPaused] = createSignal(false);
  const [figure, setFigure] = createSignal<Figure | null>(null);

  const pick = (product: Product) => {
    if (picked()?.id === product.id) return;
    setPicked(product);
    setPaused(false);
    setFigure(null);
  };
  const close = () => {
    setPicked(null);
    setPaused(false);
    setFigure(null);
  };
  const togglePause = () => setPaused(!paused());

  // One feed at most: the picked product's, while the panel shows it and is not paused
  const feedId = createMemo(() => {
    const p = picked();
    return p !== null && !paused() ? p.id : null;
  });
  createEffect(
    () => feedId(),
    (id) => {
      if (id === null) return;
      let live = true;
      const stopFeed = watchStock(id, (stock) => {
        if (!live) return;
        setFigure((prev) => ({ id, stock, updates: (prev?.id === id ? prev.updates : 0) + 1 }));
      });
      return () => {
        live = false;
        stopFeed();
      };
    },
  );

  // What the panel shows: only a figure of the picked product counts
  const shown = () => {
    const p = picked();
    const f = figure();
    return p !== null && f !== null && f.id === p.id ? f : null;
  };
  const stockText = () => {
    const f = shown();
    if (f === null) return "stock: …";
    return f.stock === 0 ? "stock: sold out" : `stock: ${f.stock}`;
  };
  const updatesText = () => {
    const n = shown()?.updates ?? 0;
    return n === 1 ? "1 update" : `${n} updates`;
  };
  const lowStock = () => {
    const f = shown();
    return f !== null && f.stock >= 1 && f.stock <= 3;
  };

  return (
    <main>
      <section data-testid="products">
        <Show when={loadingText()}>
          <p>loading products</p>
        </Show>
        <Show when={errorText()}>
          <p>{errorText()}</p>
          <button data-testid="retry-products" onClick={loadProducts}>
            retry
          </button>
        </Show>
        <For each={productList()}>
          {(product) => (
            <div>
              <button data-testid="product" onClick={() => pick(product)}>
                {product.title}
              </button>
            </div>
          )}
        </For>
      </section>

      <section data-testid="panel">
        <Show when={picked()} fallback={<p>pick a product</p>}>
          {(p) => (
            <>
              <h2>watching {p().title}</h2>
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
            </>
          )}
        </Show>
      </section>
    </main>
  );
}
