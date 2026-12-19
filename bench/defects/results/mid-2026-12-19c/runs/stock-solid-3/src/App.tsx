import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { fetchProducts, watchStock } from "./api.js";
import type { Product } from "./api.js";

export default function App() {
  const [products, setProducts] = createSignal<Product[] | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [picked, setPicked] = createSignal<Product | null>(null);
  const [paused, setPaused] = createSignal(false);
  const [stock, setStock] = createSignal<number | null>(null);
  const [updates, setUpdates] = createSignal(0);

  let attempt = 0;
  const load = () => {
    const mine = ++attempt;
    setError(null);
    setProducts(null);
    fetchProducts().then(
      list => {
        if (mine === attempt) setProducts(list);
      },
      (e: unknown) => {
        if (mine === attempt) setError(e instanceof Error ? e.message : String(e));
      }
    );
  };
  onSettled(load);

  const watchedId = createMemo(() => {
    const p = picked();
    return p !== null && !paused() ? p.id : null;
  });

  createEffect(
    () => watchedId(),
    id => {
      if (id === null) return;
      let open = true;
      const close = watchStock(id, n => {
        if (!open) return;
        setStock(n);
        setUpdates(u => u + 1);
      });
      return () => {
        open = false;
        close();
      };
    }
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

  return (
    <div>
      <div data-testid="products">
        <Show
          when={!error()}
          fallback={
            <div>
              <span>products error: {error()}</span>
              <button data-testid="retry-products" onClick={load}>
                retry
              </button>
            </div>
          }
        >
          <Show when={products()} fallback={<span>loading products</span>}>
            {list => (
              <For each={list()}>
                {p => (
                  <div data-testid="product" onClick={() => pick(p)}>
                    {p.title}
                  </div>
                )}
              </For>
            )}
          </Show>
        </Show>
      </div>
      <div data-testid="panel">
        <Show when={picked()} fallback={<span>pick a product</span>}>
          {p => (
            <div>
              <div>watching {p().title}</div>
              <div data-testid="stock">
                stock: {stock() === null ? "…" : stock() === 0 ? "sold out" : stock()}
              </div>
              <div data-testid="updates">
                {updates()} {updates() === 1 ? "update" : "updates"}
              </div>
              <Show when={(stock() ?? 0) >= 1 && (stock() ?? 0) <= 3}>
                <span data-testid="badge">low stock</span>
              </Show>
              <button data-testid="pause" onClick={() => setPaused(v => !v)}>
                {paused() ? "resume" : "pause"}
              </button>
              <button data-testid="close" onClick={close}>
                close
              </button>
            </div>
          )}
        </Show>
      </div>
    </div>
  );
}
