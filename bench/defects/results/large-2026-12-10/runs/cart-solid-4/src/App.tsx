import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { fetchCart, setQuantity, type CartLine } from "./api.js";

/** The user's choice for a line, shown until the cart read after its save arrives */
type Override = {
  qty: number;
  /** the click this choice came from */
  seq: number;
  /** the number of the cart read asked after this choice was accepted; null while its save is in the air */
  clearAt: number | null;
};

type Model = {
  /** the cart as the server last gave it; null before the first answer */
  base: CartLine[] | null;
  loadError: string | null;
  overrides: Map<number, Override>;
  saving: number;
  error: string;
};

const money = (n: number) => `R${n.toFixed(2)}`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const model: Model = { base: null, loadError: null, overrides: new Map(), saving: 0, error: "" };
  const [view, setView] = createSignal<Model>({ ...model, overrides: new Map() });
  const commit = () => setView({ ...model, overrides: new Map(model.overrides) });

  let disposed = false;
  let fetchSeq = 0;
  let lastApplied = 0;
  let saveSeq = 0;

  const startFetch = (): number => {
    const n = ++fetchSeq;
    fetchCart().then(
      (cart) => {
        if (disposed || n < lastApplied) return;
        lastApplied = n;
        model.base = cart;
        model.loadError = null;
        for (const [id, o] of model.overrides) {
          if (o.clearAt !== null && n >= o.clearAt) model.overrides.delete(id);
        }
        commit();
      },
      (e: unknown) => {
        if (disposed || n < lastApplied) return;
        if (model.base === null) model.loadError = messageOf(e);
        else model.error = `could not refresh: ${messageOf(e)}`;
        commit();
      },
    );
    return n;
  };

  const shownQty = (id: number): number => {
    const o = model.overrides.get(id);
    if (o) return o.qty;
    return model.base?.find((l) => l.id === id)?.quantity ?? 0;
  };

  const change = (id: number, delta: number) => {
    const next = shownQty(id) + delta;
    if (next < 0) return;
    const seq = ++saveSeq;
    model.error = "";
    model.overrides.set(id, { qty: next, seq, clearAt: null });
    model.saving++;
    commit();
    setQuantity(id, next).then(
      (res) => {
        model.saving--;
        if (disposed) return;
        if (model.base) {
          model.base = model.base.map((l) => (l.id === res.id ? { ...l, quantity: res.quantity } : l));
        }
        const n = startFetch();
        const o = model.overrides.get(id);
        if (o && o.seq === seq) o.clearAt = n;
        commit();
      },
      (e: unknown) => {
        model.saving--;
        if (disposed) return;
        model.error = `could not save: ${messageOf(e)}`;
        const o = model.overrides.get(id);
        if (o && o.seq === seq) model.overrides.delete(id);
        commit();
      },
    );
  };

  const refresh = () => {
    model.error = "";
    commit();
    startFetch();
  };

  const retry = () => {
    model.loadError = null;
    commit();
    startFetch();
  };

  onSettled(() => {
    startFetch();
    return () => {
      disposed = true;
    };
  });

  const lines = createMemo(() => {
    const v = view();
    if (!v.base) return [];
    return v.base
      .map((l) => ({ ...l, quantity: v.overrides.get(l.id)?.qty ?? l.quantity }))
      .filter((l) => l.quantity > 0);
  });
  const total = createMemo(() => lines().reduce((sum, l) => sum + l.price * l.quantity, 0));
  const count = createMemo(() => lines().reduce((sum, l) => sum + l.quantity, 0));
  const status = createMemo(() => (view().saving > 0 ? "saving" : view().error));

  return (
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">
        <Show
          when={view().base !== null}
          fallback={
            <Show when={view().loadError} fallback={<p>loading cart</p>}>
              {(message) => (
                <p>
                  cart error: {message()}{" "}
                  <button data-testid="retry-cart" onClick={retry}>
                    retry
                  </button>
                </p>
              )}
            </Show>
          }
        >
          <Show when={lines().length > 0} fallback={<p>cart is empty</p>}>
            <ul>
              <For each={lines()} keyed={(l) => l.id}>
                {(line) => (
                  <li>
                    <span data-testid="line">
                      {line().title} x{line().quantity} {money(line().price * line().quantity)}
                    </span>{" "}
                    <button data-testid="more" onClick={() => change(line().id, 1)}>
                      more
                    </button>{" "}
                    <button data-testid="less" onClick={() => change(line().id, -1)}>
                      less
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </section>
      <p data-testid="total">Total: {money(total())}</p>
      <p data-testid="count">
        {count()} {count() === 1 ? "item" : "items"}
      </p>
      <p data-testid="status">{status()}</p>
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
    </main>
  );
}
