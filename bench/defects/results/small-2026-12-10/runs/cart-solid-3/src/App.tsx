import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { fetchCart, setQuantity } from "./api.js";

type CartLine = Awaited<ReturnType<typeof fetchCart>>[number];

const money = (n: number) => `R${n.toFixed(2)}`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  // The last answer of fetchCart(); null until the first one arrives
  const [server, setServer] = createSignal<CartLine[] | null>(null);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  // The quantities the user chose that the cart read has not yet confirmed
  const [choice, setChoice] = createSignal<Partial<Record<number, number>>>({});
  const [saving, setSaving] = createSignal(0);
  const [failure, setFailure] = createSignal("");

  // Bookkeeping that is read and written only by handlers and answers (not by the view)
  let shown: Partial<Record<number, number>> = {};
  const given = new Map<number, number>(); // last quantity the server gave per line
  const inAir = new Map<number, number>(); // saves in the air per line
  const needRead = new Map<number, number>(); // per line: the read that must land before its choice is dropped
  let readSeq = 0;
  let appliedSeq = 0;
  let loadedOnce = false;

  const setShown = (id: number, quantity: number | null) => {
    const next = { ...shown };
    if (quantity === null) delete next[id];
    else next[id] = quantity;
    shown = next;
    setChoice(next);
  };

  const lines = createMemo(() => {
    const chosen = choice();
    return (server() ?? [])
      .map((l) => ({ id: l.id, title: l.title, price: l.price, quantity: chosen[l.id] ?? l.quantity }))
      .filter((l) => l.quantity > 0);
  });

  const total = createMemo(() => lines().reduce((sum, l) => sum + l.price * l.quantity, 0));
  const count = createMemo(() => lines().reduce((sum, l) => sum + l.quantity, 0));
  const countText = createMemo(() => (count() === 1 ? "1 item" : `${count()} items`));
  const status = createMemo(() => (saving() > 0 ? "saving" : failure()));

  const current = (id: number) => shown[id] ?? given.get(id) ?? 0;

  const settle = (id: number) => {
    const left = (inAir.get(id) ?? 1) - 1;
    if (left > 0) inAir.set(id, left);
    else inAir.delete(id);
    setSaving((n) => n - 1);
  };

  const read = (seq: number) => {
    fetchCart().then(
      (cart) => {
        if (seq <= appliedSeq) return; // an older read never overrides a newer one
        appliedSeq = seq;
        loadedOnce = true;
        for (const l of cart) given.set(l.id, l.quantity);
        // A choice is dropped only by a read asked after its last accepted save, with no save still in the air
        const next = { ...shown };
        for (const id of Object.keys(next).map(Number)) {
          const wanted = needRead.get(id);
          if (wanted !== undefined && wanted <= seq && !inAir.has(id)) {
            delete next[id];
            needRead.delete(id);
          }
        }
        shown = next;
        setChoice(next);
        setServer(cart);
        setLoadError(null);
      },
      (err: unknown) => {
        if (seq <= appliedSeq) return;
        if (loadedOnce) setFailure(`could not refresh: ${message(err)}`);
        else setLoadError(message(err));
      },
    );
  };

  const change = (id: number, delta: number) => {
    const quantity = Math.max(0, current(id) + delta);
    setFailure("");
    setShown(id, quantity);
    inAir.set(id, (inAir.get(id) ?? 0) + 1);
    setSaving((n) => n + 1);
    setQuantity(id, quantity).then(
      (saved) => {
        settle(id);
        given.set(id, saved.quantity);
        const seq = ++readSeq;
        needRead.set(id, seq);
        read(seq);
      },
      (err: unknown) => {
        settle(id);
        setFailure(`could not save: ${message(err)}`);
        if (!inAir.has(id)) {
          // Back to what the server last gave; a save accepted earlier still shows its own quantity until its read lands
          setShown(id, needRead.has(id) ? (given.get(id) ?? null) : null);
        }
      },
    );
  };

  const refresh = () => {
    setFailure("");
    read(++readSeq);
  };

  const retry = () => {
    setLoadError(null);
    read(++readSeq);
  };

  onSettled(() => {
    read(++readSeq);
  });

  return (
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">
        <Show
          when={server()}
          fallback={<p>{loadError() === null ? "loading cart" : `cart error: ${loadError()}`}</p>}
        >
          <Show when={lines().length > 0} fallback={<p>cart is empty</p>}>
            <ul>
              <For each={lines()}>
                {(line) => (
                  <li>
                    <span data-testid="line">{`${line.title} x${line.quantity} ${money(line.price * line.quantity)}`}</span>
                    <button data-testid="more" onClick={() => change(line.id, 1)}>
                      more
                    </button>
                    <button data-testid="less" onClick={() => change(line.id, -1)}>
                      less
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </section>
      <Show when={loadError() !== null}>
        <button data-testid="retry-cart" onClick={retry}>
          retry
        </button>
      </Show>
      <p data-testid="total">{`Total: ${money(total())}`}</p>
      <p data-testid="count">{countText()}</p>
      <p data-testid="status">{status()}</p>
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
    </main>
  );
}
