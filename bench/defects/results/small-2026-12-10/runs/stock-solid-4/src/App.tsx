import { createSignal, createMemo, createEffect, For, Show } from "solid-js";
import { fetchProducts, watchStock } from "./api.js";
import type { Product } from "./api.js";

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export default function App() {
  const [products, setProducts] = createSignal<Product[] | null>(null);
  const [loadError, setLoadError] = createSignal<string | null>(null);

  const [picked, setPicked] = createSignal<Product | null>(null);
  const [paused, setPaused] = createSignal(false);
  const [stock, setStock] = createSignal<number | null>(null);
  const [updates, setUpdates] = createSignal(0);

  // Asks for the product list; the answer (or the failure) lands in the signals above.
  const askProducts = () => {
    fetchProducts().then(
      (list) => setProducts(list),
      (err: unknown) => setLoadError(message(err)),
    );
  };
  askProducts();

  const retry = () => {
    setLoadError(null);
    askProducts();
  };

  // The feed is open only while a product is picked and not paused: that product's id, else null.
  const feedId = createMemo(() => {
    const p = picked();
    return p !== null && !paused() ? p.id : null;
  });

  // One feed at a time: the effect's cleanup closes the feed of the previous id before the next opens.
  createEffect(
    () => feedId(),
    (id) => {
      if (id === null) return;
      const close = watchStock(id, (n) => {
        // A figure only counts for the product the panel shows now.
        if (picked()?.id !== id) return;
        setStock(n);
        setUpdates((u) => u + 1);
      });
      return () => close();
    },
  );

  const pick = (p: Product) => {
    if (picked()?.id === p.id) return;
    setPicked(p);
    setPaused(false);
    setStock(null);
    setUpdates(0);
  };

  const close = () => {
    setPicked(null);
    setPaused(false);
    setStock(null);
    setUpdates(0);
  };

  const togglePause = () => setPaused((x) => !x);

  const stockText = () => {
    const s = stock();
    if (s === null) return "stock: …";
    if (s === 0) return "stock: sold out";
    return `stock: ${s}`;
  };

  const updatesText = () => `${updates()} ${updates() === 1 ? "update" : "updates"}`;

  const low = () => {
    const s = stock();
    return s !== null && s >= 1 && s <= 3;
  };

  return (
    <main>
      <section>
        <div data-testid="products">
          <Show when={products() === null && loadError() === null}>
            <p>loading products</p>
          </Show>
          <Show when={loadError() !== null}>
            <p>{`products error: ${loadError()}`}</p>
            <button type="button" data-testid="retry-products" onClick={retry}>
              retry
            </button>
          </Show>
          <ul>
            <For each={products() ?? []}>
              {(p) => (
                <li>
                  <button type="button" data-testid="product" onClick={() => pick(p)}>
                    {p.title}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </div>
      </section>

      <section data-testid="panel">
        <Show when={picked()} fallback={<p>pick a product</p>}>
          {(p) => (
            <>
              <h2>{`watching ${p().title}`}</h2>
              <p data-testid="stock">{stockText()}</p>
              <p data-testid="updates">{updatesText()}</p>
              <Show when={low()}>
                <span data-testid="badge">low stock</span>
              </Show>
              <button type="button" data-testid="pause" onClick={togglePause}>
                {paused() ? "resume" : "pause"}
              </button>
              <button type="button" data-testid="close" onClick={close}>
                close
              </button>
            </>
          )}
        </Show>
      </section>
    </main>
  );
}
