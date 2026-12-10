import { createEffect, createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { fetchProducts, watchStock } from "./api.js";
import type { Product } from "./api.js";

/** What the panel shows about the product it is on: the latest figure and how many came, for that product only */
type View = { id: number; latest: number | null; updates: number };

export default function App() {
  const [reloads, setReloads] = createSignal(0);
  const products = createMemo(() => {
    reloads();
    return fetchProducts();
  });

  const [picked, setPicked] = createSignal<Product | null>(null);
  const [paused, setPaused] = createSignal(false);
  const [view, setView] = createSignal<View | null>(null);

  // The product whose feed should be open: the picked one, unless paused or nothing is picked
  const feedId = createMemo(() => {
    const p = picked();
    return p !== null && !paused() ? p.id : null;
  });

  // Opens one feed per id; the cleanup closes it when the id changes, the panel closes or the feed is paused
  createEffect(feedId, (id) => {
    if (id === null) return;
    return watchStock(id, (stock) => {
      setView((v) => (v !== null && v.id === id ? { id, latest: stock, updates: v.updates + 1 } : v));
    });
  });

  const pick = (p: Product) => {
    if (picked()?.id === p.id) return;
    setPicked(p);
    setPaused(false);
    setView({ id: p.id, latest: null, updates: 0 });
  };

  const close = () => {
    setPicked(null);
    setPaused(false);
    setView(null);
  };

  const stockText = () => {
    const latest = view()?.latest ?? null;
    if (latest === null) return "stock: …";
    return latest === 0 ? "stock: sold out" : `stock: ${latest}`;
  };

  const updatesText = () => {
    const n = view()?.updates ?? 0;
    return `${n} ${n === 1 ? "update" : "updates"}`;
  };

  const low = () => {
    const latest = view()?.latest ?? null;
    return latest !== null && latest >= 1 && latest <= 3;
  };

  return (
    <main>
      <section data-testid="products-box">
        <div data-testid="products">
          <Errored
            fallback={(err) => (
              <div>
                {`products error: ${(err() as Error).message}`}
                <button data-testid="retry-products" onClick={() => setReloads((n) => n + 1)}>
                  retry
                </button>
              </div>
            )}
          >
            <Loading fallback={<span>loading products</span>}>
              <For each={products()}>
                {(p) => (
                  <button data-testid="product" onClick={() => pick(p)}>
                    {p.title}
                  </button>
                )}
              </For>
            </Loading>
          </Errored>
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
              <button data-testid="pause" onClick={() => setPaused(!paused())}>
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
