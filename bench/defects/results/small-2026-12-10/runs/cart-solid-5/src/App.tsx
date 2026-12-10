import { createMemo, createSignal, For, onSettled } from "solid-js";
import { fetchCart, setQuantity } from "./api.js";
import type { CartLine } from "./api";

// One line the user has changed. `quantity` is the latest choice; `inAir` counts its saves not yet answered;
// `readAfter` is the number of the newest cart read started after one of its saves was accepted.
type Pending = { quantity: number; inAir: number; readAfter: number };
type Pendings = Record<number, Pending | undefined>;

const money = (cents: number) => `R${(cents / 100).toFixed(2)}`;
const lineCents = (line: CartLine) => Math.round(line.price * 100) * line.quantity;

export default function App() {
  // The last cart the server gave (null until one has arrived).
  const [base, setBase] = createSignal<CartLine[] | null>(null);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [pending, setPending] = createSignal<Pendings>({});
  // The message of the last declined save or failed refresh; cleared when a change or a read starts.
  const [failure, setFailure] = createSignal<string | null>(null);

  // Bookkeeping that no view reads: how many cart reads were started, and the newest one applied.
  let started = 0;
  let applied = 0;

  // Every change to `pending` goes through here. An entry whose saves have all answered, and whose read
  // has been applied, is dropped, so its line shows the server's quantity again.
  const update = (change: (p: Pendings) => Pendings) =>
    setPending((prev) => {
      const next = change(prev);
      const kept: Pendings = {};
      for (const [id, entry] of Object.entries(next)) {
        if (entry && !(entry.inAir === 0 && entry.readAfter <= applied)) kept[Number(id)] = entry;
      }
      return kept;
    });

  // Starts a cart read. Only the newest read started is applied, so an older answer cannot overwrite it.
  const readCart = (): number => {
    const n = ++started;
    setFailure(null);
    if (base() === null) setLoadError(null);
    fetchCart().then(
      (lines) => {
        if (n > applied) {
          applied = n;
          setBase(lines);
          setLoadError(null);
          update((p) => p);
        }
      },
      (error: Error) => {
        if (base() === null) setLoadError(error.message);
        else setFailure(`could not refresh: ${error.message}`);
      },
    );
    return n;
  };

  const shown = createMemo<CartLine[]>(() => {
    const changed = pending();
    return (base() ?? [])
      .map((line) => ({ ...line, quantity: changed[line.id]?.quantity ?? line.quantity }))
      .filter((line) => line.quantity > 0);
  });
  const saving = createMemo(() => Object.values(pending()).some((p) => p !== undefined && p.inAir > 0));
  const total = createMemo(() => shown().reduce((sum, line) => sum + lineCents(line), 0));
  const count = createMemo(() => shown().reduce((n, line) => n + line.quantity, 0));

  const change = (id: number, step: number) => {
    const line = shown().find((l) => l.id === id);
    if (!line) return;
    const quantity = line.quantity + step;
    setFailure(null);
    update((p) => {
      const cur = p[id] ?? { quantity, inAir: 0, readAfter: 0 };
      return { ...p, [id]: { ...cur, quantity, inAir: cur.inAir + 1 } };
    });
    setQuantity(id, quantity).then(
      () => {
        const n = readCart();
        update((p) => {
          const cur = p[id];
          return cur ? { ...p, [id]: { ...cur, inAir: cur.inAir - 1, readAfter: n } } : p;
        });
      },
      (error: Error) => {
        update((p) => {
          const cur = p[id];
          return cur ? { ...p, [id]: { ...cur, inAir: cur.inAir - 1 } } : p;
        });
        setFailure(`could not save: ${error.message}`);
      },
    );
  };

  onSettled(() => {
    readCart();
  });

  const lineText = (line: CartLine) => `${line.title} x${line.quantity} ${money(lineCents(line))}`;

  return (
    <main>
      <section data-testid="cart">
        {base() === null ? (
          loadError() === null ? (
            "loading cart"
          ) : (
            <>
              cart error: {loadError()}{" "}
              <button
                data-testid="retry-cart"
                onClick={() => {
                  readCart();
                }}
              >
                retry
              </button>
            </>
          )
        ) : shown().length === 0 ? (
          "cart is empty"
        ) : (
          <ul>
            <For each={shown()} keyed={(line) => line.id}>
              {(line) => (
                <li>
                  <span data-testid="line">{lineText(line())}</span>
                  <button
                    data-testid="more"
                    onClick={() => {
                      change(line().id, 1);
                    }}
                  >
                    more
                  </button>
                  <button
                    data-testid="less"
                    onClick={() => {
                      change(line().id, -1);
                    }}
                  >
                    less
                  </button>
                </li>
              )}
            </For>
          </ul>
        )}
      </section>
      <p data-testid="status">{saving() ? "saving" : (failure() ?? "")}</p>
      <p data-testid="total">{`Total: ${money(total())}`}</p>
      <p data-testid="count">{count() === 1 ? "1 item" : `${count()} items`}</p>
      <button
        data-testid="refresh"
        onClick={() => {
          readCart();
        }}
      >
        refresh
      </button>
    </main>
  );
}
