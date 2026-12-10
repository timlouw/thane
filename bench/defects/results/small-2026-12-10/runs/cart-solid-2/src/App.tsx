import { createMemo, createSignal, For, onSettled } from 'solid-js';
import { fetchCart, setQuantity } from './api.js';
import type { CartLine } from './api.js';

/**
 * The cart's bookkeeping. Plain data, read and written in event handlers and promise callbacks; the page
 * re-reads it through `version`, which is bumped after every change.
 *
 * - `lines`: the products as the server last gave them. A line's `quantity` is the last quantity the server gave.
 * - `draft`: the quantity the user chose for a line whose change is not yet settled. It is shown in place of the
 *   server's quantity until a cart read asked after the line's last accepted save has arrived.
 * - `inFlight`: saves in the air, per line.
 * - `ownFetch`: the sequence number of the cart read asked when the line's last save was accepted.
 * - `givenSeq`: the sequence number of the save whose answer last set a line's quantity, so a late answer
 *   for an older save cannot overwrite a newer one.
 * - `appliedFetch`: the newest cart read applied; an older read that arrives later is dropped.
 */
type Cart = {
  lines: CartLine[] | null;
  loadError: string | null;
  failure: string | null;
  draft: Map<number, number>;
  inFlight: Map<number, number>;
  ownFetch: Map<number, number>;
  givenSeq: Map<number, number>;
  seq: number;
  appliedFetch: number;
};

type ReadKind = 'load' | 'refresh' | 'after-save';

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const count = (map: Map<number, number>, id: number): number => map.get(id) ?? 0;
const money = (cents: number): string => `R${(cents / 100).toFixed(2)}`;

export default function App() {
  const cart: Cart = {
    lines: null,
    loadError: null,
    failure: null,
    draft: new Map(),
    inFlight: new Map(),
    ownFetch: new Map(),
    givenSeq: new Map(),
    seq: 0,
    appliedFetch: 0,
  };
  const [version, setVersion] = createSignal(0);
  const bump = () => setVersion(v => v + 1);

  /** asks the cart again; returns the sequence number of this read */
  function readCart(kind: ReadKind): number {
    const seq = ++cart.seq;
    if (cart.lines === null) cart.loadError = null;
    bump();
    fetchCart().then(
      lines => {
        if (seq < cart.appliedFetch) return;
        cart.appliedFetch = seq;
        cart.lines = lines.map(line => ({ ...line }));
        for (const id of [...cart.draft.keys()]) {
          // a line keeps the user's choice until its saves have answered and a read asked after them arrives
          if (count(cart.inFlight, id) === 0 && seq >= count(cart.ownFetch, id)) cart.draft.delete(id);
        }
        bump();
      },
      error => {
        if (seq < cart.appliedFetch) return;
        const message = errorMessage(error);
        if (kind !== 'load') cart.failure = `could not refresh: ${message}`;
        if (cart.lines === null) cart.loadError = message;
        bump();
      },
    );
    return seq;
  }

  function change(id: number, step: number) {
    const line = cart.lines?.find(l => l.id === id);
    if (!line) return;
    const next = (cart.draft.get(id) ?? line.quantity) + step;
    cart.failure = null;
    cart.draft.set(id, next);
    cart.inFlight.set(id, count(cart.inFlight, id) + 1);
    const seq = ++cart.seq;
    bump();
    setQuantity(id, next).then(
      answer => {
        cart.inFlight.set(id, count(cart.inFlight, id) - 1);
        if (seq > count(cart.givenSeq, id)) {
          cart.givenSeq.set(id, seq);
          cart.lines = cart.lines?.map(l => (l.id === id ? { ...l, quantity: answer.quantity } : l)) ?? null;
        }
        cart.ownFetch.set(id, readCart('after-save'));
        bump();
      },
      error => {
        cart.inFlight.set(id, count(cart.inFlight, id) - 1);
        cart.failure = `could not save: ${errorMessage(error)}`;
        // the line goes back to the quantity the server last gave, unless a later change is still saving
        if (count(cart.inFlight, id) === 0) cart.draft.delete(id);
        bump();
      },
    );
  }

  function refresh() {
    cart.failure = null;
    readCart('refresh');
  }

  onSettled(() => {
    readCart('load');
  });

  const view = createMemo(() => {
    void version();
    const lines = cart.lines;
    const rows = (lines ?? [])
      .map(line => {
        const quantity = cart.draft.get(line.id) ?? line.quantity;
        const cents = Math.round(line.price * 100) * quantity;
        return {
          id: line.id,
          quantity,
          cents,
          text: `${line.title} x${quantity} ${money(cents)}`,
        };
      })
      .filter(row => row.quantity > 0);
    const saving = [...cart.inFlight.values()].some(n => n > 0);
    const total = rows.reduce((sum, row) => sum + row.cents, 0);
    const items = rows.reduce((sum, row) => sum + row.quantity, 0);
    return {
      loading: lines === null && cart.loadError === null,
      error: lines === null ? cart.loadError : null,
      loaded: lines !== null,
      rows,
      status: saving ? 'saving' : (cart.failure ?? ''),
      total: `Total: ${money(total)}`,
      count: `${items} ${items === 1 ? 'item' : 'items'}`,
    };
  });

  return (
    <main>
      <h1>Cart</h1>
      <div data-testid="cart">
        {view().loading && <p>loading cart</p>}
        {view().error !== null && (
          <>
            <p>{`cart error: ${view().error}`}</p>
            <button data-testid="retry-cart" onClick={() => readCart('load')}>
              retry
            </button>
          </>
        )}
        {view().loaded && view().rows.length === 0 && <p>cart is empty</p>}
        <ul>
          <For each={view().rows} keyed={row => row.id}>
            {row => (
              <li>
                <span data-testid="line">{row().text}</span>
                <button data-testid="more" onClick={() => change(row().id, 1)}>
                  more
                </button>
                <button data-testid="less" onClick={() => change(row().id, -1)}>
                  less
                </button>
              </li>
            )}
          </For>
        </ul>
      </div>
      <p data-testid="status">{view().status}</p>
      <p data-testid="total">{view().total}</p>
      <p data-testid="count">{view().count}</p>
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
    </main>
  );
}
