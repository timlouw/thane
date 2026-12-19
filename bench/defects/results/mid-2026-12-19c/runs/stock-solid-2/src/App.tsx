import { createSignal, createEffect, For, Show, onSettled } from "solid-js";
import { fetchProducts, watchStock } from "./api.js";
import type { Product } from "./api.js";

export default function App() {
  const [products, setProducts] = createSignal<Product[] | undefined>(undefined);
  const [error, setError] = createSignal<string | undefined>(undefined);
  const [picked, setPicked] = createSignal<Product | undefined>(undefined);
  const [paused, setPaused] = createSignal(false);
  const [stock, setStock] = createSignal<number | undefined>(undefined);
  const [updates, setUpdates] = createSignal(0);

  let token = 0;
  const load = () => {
    const mine = ++token;
    setError(undefined);
    setProducts(undefined);
    fetchProducts().then(
      list => {
        if (mine === token) setProducts(list);
      },
      (e: unknown) => {
        if (mine === token) setError(e instanceof Error ? e.message : String(e));
      }
    );
  };
  onSettled(load);

  createEffect(
    () => ({ id: picked()?.id, off: paused() }),
    ({ id, off }) => {
      if (id === undefined || off) return;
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
    setStock(undefined);
    setUpdates(0);
    setPaused(false);
    setPicked(p);
  };
  const close = () => {
    setPicked(undefined);
    setPaused(false);
    setStock(undefined);
    setUpdates(0);
  };

  return (
    <div>
      <div data-testid="products">
        <Show when={error() === undefined} fallback={
          <div>
            <span>products error: {error()}</span>
            <button data-testid="retry-products" onClick={load}>retry</button>
          </div>
        }>
          <Show when={products()} fallback={<span>loading products</span>}>
            {list => (
              <For each={list()}>
                {p => (
                  <div data-testid="product" onClick={() => pick(p)}>{p.title}</div>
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
                {stock() === undefined ? "stock: …" : stock() === 0 ? "stock: sold out" : `stock: ${stock()}`}
              </div>
              <div data-testid="updates">{updates() === 1 ? "1 update" : `${updates()} updates`}</div>
              <Show when={stock() !== undefined && stock()! >= 1 && stock()! <= 3}>
                <span data-testid="badge">low stock</span>
              </Show>
              <button data-testid="pause" onClick={() => setPaused(x => !x)}>
                {paused() ? "resume" : "pause"}
              </button>
              <button data-testid="close" onClick={close}>close</button>
            </div>
          )}
        </Show>
      </div>
    </div>
  );
}
