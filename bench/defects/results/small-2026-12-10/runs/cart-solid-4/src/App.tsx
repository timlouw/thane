import { createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import { fetchCart, setQuantity } from './api.js';
import type { CartLine } from './api.js';

const cents = (price: number) => Math.round(price * 100);
const money = (c: number) => `R${(c / 100).toFixed(2)}`;

export default function App() {
  // What the page shows
  const [catalog, setCatalog] = createSignal<CartLine[] | null>(null);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  // The quantity the server last gave for each line
  const [server, setServer] = createSignal<ReadonlyMap<number, number>>(new Map());
  // The user's choice for each line that has not yet been confirmed by a cart read
  const [choices, setChoices] = createSignal<ReadonlyMap<number, number>>(new Map());
  const [inAir, setInAir] = createSignal(0);
  const [failure, setFailure] = createSignal('');

  // Bookkeeping that no view reads
  let clock = 0;
  const tick = () => ++clock;
  let saveNo = 0;
  let readNo = 0;
  let applied = 0; // the newest read whose answer has been shown
  const saves = new Map<number, number>(); // saves in the air, per line
  const settled = new Map<number, number>(); // clock of each line's last answered save
  const newestSave = new Map<number, number>(); // save number of each line's latest click

  const shown = (id: number) => choices().get(id) ?? server().get(id) ?? 0;

  // Asks the cart again. `first` is the page's first load (or its retry), whose failure is the cart error.
  const ask = (first: boolean) => {
    const n = ++readNo;
    const issuedAt = tick();
    fetchCart().then(
      (data) => {
        if (n < applied) return;
        applied = n;
        setCatalog(data);
        setLoadError(null);
        setServer(new Map(data.map((l) => [l.id, l.quantity])));
        // A choice stays while its line has a save in the air, or a save answered after this read was asked
        setChoices(
          (c) =>
            new Map([...c].filter(([id]) => (saves.get(id) ?? 0) > 0 || (settled.get(id) ?? 0) > issuedAt)),
        );
      },
      (err: Error) => {
        if (first) setLoadError(err.message);
        else setFailure(`could not refresh: ${err.message}`);
      },
    );
  };

  const change = (id: number, by: number) => {
    const next = shown(id) + by;
    const save = ++saveNo;
    newestSave.set(id, save);
    setFailure('');
    setChoices((c) => new Map(c).set(id, next));
    saves.set(id, (saves.get(id) ?? 0) + 1);
    setInAir((n) => n + 1);
    const answered = () => {
      saves.set(id, (saves.get(id) ?? 1) - 1);
      setInAir((n) => n - 1);
      settled.set(id, tick());
    };
    setQuantity(id, next).then(
      (saved) => {
        answered();
        setServer((s) => new Map(s).set(id, saved.quantity));
        ask(false);
      },
      (err: Error) => {
        answered();
        setFailure(`could not save: ${err.message}`);
        if (newestSave.get(id) === save) {
          setChoices((c) => {
            const m = new Map(c);
            m.delete(id);
            return m;
          });
        }
      },
    );
  };

  const lines = createMemo(() =>
    (catalog() ?? [])
      .map((p) => ({ id: p.id, title: p.title, price: p.price, quantity: shown(p.id) }))
      .filter((l) => l.quantity > 0),
  );
  const total = createMemo(() => lines().reduce((sum, l) => sum + cents(l.price) * l.quantity, 0));
  const count = createMemo(() => lines().reduce((sum, l) => sum + l.quantity, 0));
  const status = createMemo(() => (inAir() > 0 ? 'saving' : failure()));

  onSettled(() => ask(true));

  return (
    <main>
      <Show
        when={catalog() !== null}
        fallback={
          <>
            <p data-testid="cart">
              {loadError() === null ? 'loading cart' : `cart error: ${loadError()}`}
            </p>
            <Show when={loadError() !== null}>
              <button
                data-testid="retry-cart"
                onClick={() => {
                  setLoadError(null);
                  ask(true);
                }}
              >
                retry
              </button>
            </Show>
          </>
        }
      >
        <Show when={lines().length > 0} fallback={<p data-testid="cart">cart is empty</p>}>
          <ul data-testid="cart">
            <For each={lines()} keyed={(l) => l.id}>
              {(line) => (
                <li>
                  <span data-testid="line">
                    {`${line().title} x${line().quantity} ${money(cents(line().price) * line().quantity)}`}
                  </span>
                  <button data-testid="more" onClick={() => change(line().id, 1)}>
                    more
                  </button>
                  <button data-testid="less" onClick={() => change(line().id, -1)}>
                    less
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>

      <p data-testid="total">{`Total: ${money(total())}`}</p>
      <p data-testid="count">{count() === 1 ? '1 item' : `${count()} items`}</p>
      <p data-testid="status">{status()}</p>
      <button
        data-testid="refresh"
        onClick={() => {
          setFailure('');
          ask(false);
        }}
      >
        refresh
      </button>
    </main>
  );
}
