import { createSignal, For, Show } from "solid-js";
import { fetchCart, setQuantity } from "./api.js";
import type { CartLine } from "./api.d.ts";

const money = (n: number) => "R" + n.toFixed(2);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [server, setServer] = createSignal<CartLine[] | null>(null);
  const [choice, setChoice] = createSignal<Record<number, number>>({});
  const [loading, setLoading] = createSignal(true);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(0);
  const [failure, setFailure] = createSignal("");

  // plain mirrors (signals only update after a flush)
  let serverNow: CartLine[] | null = null;
  const choiceNow: Record<number, number> = {};
  const open = new Map<number, number>(); // unresolved changes per line
  let savingNow = 0;
  let seq = 0;
  let applied = 0;

  const publishChoice = () => setChoice({ ...choiceNow });

  const quantityOf = (id: number) => {
    if (id in choiceNow) return choiceNow[id];
    return serverNow?.find(l => l.id === id)?.quantity ?? 0;
  };

  const settle = (id: number) => {
    const n = (open.get(id) ?? 1) - 1;
    if (n <= 0) {
      open.delete(id);
      delete choiceNow[id];
      publishChoice();
    } else open.set(id, n);
  };

  // returns a promise that settles when the read has been handled
  const read = async (initial: boolean): Promise<void> => {
    const mine = ++seq;
    try {
      const data = await fetchCart();
      if (mine > applied) {
        applied = mine;
        serverNow = data;
        setServer(data);
      }
      setLoadError(null);
      setLoading(false);
    } catch (e) {
      if (serverNow === null) {
        setLoadError(msg(e));
        setLoading(false);
      } else if (!initial) {
        setFailure("could not refresh: " + msg(e));
      }
    }
  };

  const retry = () => {
    setLoadError(null);
    setLoading(true);
    void read(true);
  };

  const refresh = () => {
    setFailure("");
    void read(false);
  };

  const change = (id: number, delta: number) => {
    const q = Math.max(0, quantityOf(id) + delta);
    if (q === quantityOf(id) && delta < 0) return;
    choiceNow[id] = q;
    open.set(id, (open.get(id) ?? 0) + 1);
    publishChoice();
    setFailure("");
    savingNow++;
    setSaving(savingNow);
    setQuantity(id, q).then(
      async () => {
        savingNow--;
        setSaving(savingNow);
        setFailure("");
        await read(false);
        settle(id);
      },
      (e: unknown) => {
        savingNow--;
        setSaving(savingNow);
        setFailure("could not save: " + msg(e));
        settle(id);
      }
    );
  };

  const lines = () => {
    const c = choice();
    return (server() ?? [])
      .map(l => ({ ...l, quantity: l.id in c ? c[l.id] : l.quantity }))
      .filter(l => l.quantity > 0);
  };
  const total = () => lines().reduce((s, l) => s + l.price * l.quantity, 0);
  const count = () => lines().reduce((s, l) => s + l.quantity, 0);

  void read(true);

  return (
    <div>
      <div data-testid="cart">
        <Show when={!loading()} fallback="loading cart">
          <Show
            when={loadError() === null}
            fallback={
              <>
                <span>{"cart error: " + loadError()}</span>
                <button data-testid="retry-cart" onClick={retry}>
                  retry
                </button>
              </>
            }
          >
            <Show when={lines().length > 0} fallback="cart is empty">
              <ul>
                <For each={lines()} keyed={l => l.id}>
                  {l => (
                    <li>
                      <span data-testid="line">
                        {l().title + " x" + l().quantity + " " + money(l().price * l().quantity)}
                      </span>
                      <button data-testid="more" onClick={() => change(l().id, 1)}>
                        more
                      </button>
                      <button data-testid="less" onClick={() => change(l().id, -1)}>
                        less
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
        </Show>
      </div>
      <div data-testid="status">{saving() > 0 ? "saving" : failure()}</div>
      <div data-testid="total">{"Total: " + money(total())}</div>
      <div data-testid="count">{count() + (count() === 1 ? " item" : " items")}</div>
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
    </div>
  );
}
