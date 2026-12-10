import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { fetchCart, setQuantity, type CartLine } from "./api.js";

/** What the app remembers about a line the user changed. */
type Choice = {
  /** the quantity the user chose last */
  quantity: number;
  /** number given to the latest change of this line */
  version: number;
  /** versions of this line's saves still in the air */
  pending: Set<number>;
  /** once the latest change is accepted: the first cart read that may replace the choice */
  clearFrom: number | null;
};

const money = (cents: number) => `R${(cents / 100).toFixed(2)}`;
const cents = (price: number) => Math.round(price * 100);
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  // What is shown
  const [cart, setCart] = createSignal<CartLine[] | null>(null);
  const [chosen, setChosen] = createSignal<Record<number, number>>({});
  const [loading, setLoading] = createSignal(true);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(0);
  const [failure, setFailure] = createSignal("");

  // Bookkeeping, read and written only in handlers and answers
  let server: CartLine[] | null = null; // the quantities the server last gave
  const choices = new Map<number, Choice>();
  let fetchSeq = 0; // number of the last cart read asked
  let appliedSeq = 0; // number of the newest cart read shown
  let savesInAir = 0;

  const publishChoices = () => {
    const next: Record<number, number> = {};
    for (const [id, c] of choices) next[id] = c.quantity;
    setChosen(next);
  };

  const publishServer = () => setCart(server ? server.map((l) => ({ ...l })) : null);

  /** a choice whose save was accepted and read back gives way to the server's cart */
  const settleChoices = () => {
    for (const [id, c] of choices) {
      if (c.pending.size === 0 && c.clearFrom !== null && appliedSeq >= c.clearFrom) choices.delete(id);
    }
  };

  const read = () => {
    const seq = ++fetchSeq;
    setFailure("");
    fetchCart().then(
      (lines) => {
        if (seq < appliedSeq) return;
        appliedSeq = seq;
        server = lines.map((l) => ({ ...l }));
        settleChoices();
        setLoading(false);
        setLoadError(null);
        publishServer();
        publishChoices();
      },
      (e: unknown) => {
        if (seq < appliedSeq) return;
        if (server === null) {
          setLoading(false);
          setLoadError(messageOf(e));
        } else {
          setFailure(`could not refresh: ${messageOf(e)}`);
        }
      },
    );
    return seq;
  };

  const retry = () => {
    setLoading(true);
    setLoadError(null);
    read();
  };

  const shownQuantity = (id: number): number => {
    const c = choices.get(id);
    if (c) return c.quantity;
    return server?.find((l) => l.id === id)?.quantity ?? 0;
  };

  const change = (id: number, by: number) => {
    const quantity = Math.max(0, shownQuantity(id) + by);
    const prev = choices.get(id);
    const c: Choice = prev ?? { quantity, version: 0, pending: new Set(), clearFrom: null };
    c.quantity = quantity;
    c.version += 1;
    c.clearFrom = null;
    const version = c.version;
    c.pending.add(version);
    choices.set(id, c);
    publishChoices();

    setFailure("");
    savesInAir += 1;
    setSaving(savesInAir);

    setQuantity(id, quantity).then(
      (answer) => {
        savesInAir -= 1;
        setSaving(savesInAir);
        c.pending.delete(version);
        const line = server?.find((l) => l.id === answer.id);
        if (line) line.quantity = answer.quantity;
        const seq = read();
        if (choices.get(id) === c && version === c.version) c.clearFrom = seq;
        publishServer();
      },
      (e: unknown) => {
        savesInAir -= 1;
        setSaving(savesInAir);
        c.pending.delete(version);
        if (choices.get(id) === c) {
          if (version === c.version) choices.delete(id);
          else settleChoices();
        }
        setFailure(`could not save: ${messageOf(e)}`);
        publishChoices();
      },
    );
  };

  onSettled(() => {
    read();
  });

  const lines = createMemo(() => {
    const base = cart() ?? [];
    const over = chosen();
    return base
      .map((l) => ({ ...l, quantity: over[l.id] ?? l.quantity }))
      .filter((l) => l.quantity > 0);
  });

  const totalCents = createMemo(() => lines().reduce((sum, l) => sum + cents(l.price) * l.quantity, 0));
  const itemCount = createMemo(() => lines().reduce((sum, l) => sum + l.quantity, 0));

  const status = () => (saving() > 0 ? "saving" : failure());

  return (
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">
        <Show
          when={!loading()}
          fallback={<p>loading cart</p>}
        >
          <Show
            when={loadError() === null}
            fallback={
              <p>
                <span>cart error: {loadError()}</span>{" "}
                <button type="button" data-testid="retry-cart" onClick={retry}>
                  retry
                </button>
              </p>
            }
          >
            <Show when={lines().length > 0} fallback={<p>cart is empty</p>}>
              <ul>
                <For each={lines()} keyed={(l) => l.id}>
                  {(line) => (
                    <li>
                      <span data-testid="line">
                        {`${line().title} x${line().quantity} ${money(cents(line().price) * line().quantity)}`}
                      </span>{" "}
                      <button type="button" data-testid="more" onClick={() => change(line().id, 1)}>
                        more
                      </button>{" "}
                      <button type="button" data-testid="less" onClick={() => change(line().id, -1)}>
                        less
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
        </Show>
      </section>
      <p data-testid="total">Total: {money(totalCents())}</p>
      <p data-testid="count">{itemCount() === 1 ? "1 item" : `${itemCount()} items`}</p>
      <p data-testid="status">{status()}</p>
      <button type="button" data-testid="refresh" onClick={() => (server === null ? retry() : read())}>
        refresh
      </button>
    </main>
  );
}
