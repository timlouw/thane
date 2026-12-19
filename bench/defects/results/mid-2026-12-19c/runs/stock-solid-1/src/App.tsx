import { createSignal, createMemo, createEffect, onSettled, For, Show, Switch, Match } from "solid-js";
import { fetchProducts, watchStock } from "./api.js";
import type { Product } from "./api.js";

type Products = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; list: Product[] };

export default function App() {
  const [products, setProducts] = createSignal<Products>({ state: "loading" });
  const [picked, setPicked] = createSignal<Product | null>(null);
  const [paused, setPaused] = createSignal(false);
  const [stock, setStock] = createSignal<number | null>(null);
  const [updates, setUpdates] = createSignal(0);

  let attempt = 0;
  const load = () => {
    const mine = ++attempt;
    setProducts({ state: "loading" });
    fetchProducts().then(
      list => {
        if (mine === attempt) setProducts({ state: "ready", list });
      },
      (e: unknown) => {
        if (mine === attempt) setProducts({ state: "error", message: e instanceof Error ? e.message : String(e) });
      }
    );
  };
  onSettled(() => load());

  const pick = (p: Product) => {
    if (picked()?.id === p.id) return;
    setPicked(p);
    setPaused(false);
    setStock(null);
    setUpdates(0);
  };

  const feedId = createMemo(() => (paused() ? null : (picked()?.id ?? null)));

  createEffect(
    () => feedId(),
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

  return (
    <div>
      <div data-testid="products">
        <Switch>
          <Match when={products().state === "loading"}>loading products</Match>
          <Match when={products().state === "error"}>
            <span>products error: {(products() as { message: string }).message}</span>
            <button data-testid="retry-products" onClick={load}>
              retry
            </button>
          </Match>
          <Match when={products().state === "ready"}>
            <For each={(products() as { list: Product[] }).list}>
              {p => (
                <div data-testid="product" onClick={() => pick(p)}>
                  {p.title}
                </div>
              )}
            </For>
          </Match>
        </Switch>
      </div>
      <div data-testid="panel">
        <Show when={picked()} fallback={"pick a product"}>
          {p => (
            <div>
              <div>watching {p().title}</div>
              <div data-testid="stock">
                {stock() === null ? "stock: …" : stock() === 0 ? "stock: sold out" : `stock: ${stock()}`}
              </div>
              <div data-testid="updates">{updates() === 1 ? "1 update" : `${updates()} updates`}</div>
              <Show when={stock() !== null && stock()! >= 1 && stock()! <= 3}>
                <span data-testid="badge">low stock</span>
              </Show>
              <button data-testid="pause" onClick={() => setPaused(v => !v)}>
                {paused() ? "resume" : "pause"}
              </button>
              <button
                data-testid="close"
                onClick={() => {
                  setPicked(null);
                  setPaused(false);
                  setStock(null);
                  setUpdates(0);
                }}
              >
                close
              </button>
            </div>
          )}
        </Show>
      </div>
    </div>
  );
}
