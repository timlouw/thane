import { createMemo, createSignal, For, Match, onSettled, Switch } from 'solid-js';
import { fetchCart, setQuantity, type CartLine } from './api.js';

/** One change the user made to a line: `fetchSeq` is null while its save is in the air, then the number of the
 * cart read started after the server accepted it. The line shows its latest change until that read arrives. */
type Change = { quantity: number; fetchSeq: number | null };

type View = {
  phase: 'loading' | 'error' | 'ready';
  loadError: string;
  /** the lines as shown: quantities include the changes not yet confirmed; lines at 0 are left out */
  lines: CartLine[];
  status: string;
};

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const money = (n: number): string => `R${(Math.round(n * 100) / 100).toFixed(2)}`;

export default function App() {
  // The cart's state lives in plain variables, written only by the handlers and the server's answers; every
  // change is published to the screen as one immutable view.
  let server: CartLine[] = [];
  let phase: View['phase'] = 'loading';
  let loadError = '';
  const changes = new Map<number, Change[]>();
  let savesInAir = 0;
  let failure = '';
  let fetchSeq = 0; // number of the last cart read started
  let appliedFetch = 0; // number of the newest cart read whose answer is shown

  const shownQuantity = (line: CartLine): number => {
    const list = changes.get(line.id);
    return list && list.length > 0 ? list[list.length - 1].quantity : line.quantity;
  };

  const makeView = (): View => ({
    phase,
    loadError,
    lines: server.map((line) => ({ ...line, quantity: shownQuantity(line) })).filter((line) => line.quantity > 0),
    status: savesInAir > 0 ? 'saving' : failure,
  });

  const [view, setView] = createSignal<View>(makeView());
  const publish = () => setView(makeView());

  function readCart() {
    const k = ++fetchSeq;
    fetchCart().then(
      (cart) => {
        if (k <= appliedFetch) return; // an older read than the one shown
        appliedFetch = k;
        server = cart;
        phase = 'ready';
        // A change is confirmed once a read started after its save was accepted arrives; that also ends the
        // changes made before it on the same line.
        for (const [id, list] of changes) {
          let last = -1;
          list.forEach((change, i) => {
            if (change.fetchSeq !== null && change.fetchSeq <= k) last = i;
          });
          if (last >= 0) list.splice(0, last + 1);
          if (list.length === 0) changes.delete(id);
        }
        publish();
      },
      (e: unknown) => {
        if (k <= appliedFetch) return;
        if (phase === 'ready') {
          failure = `could not refresh: ${messageOf(e)}`;
        } else {
          phase = 'error';
          loadError = messageOf(e);
        }
        publish();
      },
    );
  }

  function load() {
    if (phase !== 'ready') phase = 'loading';
    else failure = '';
    readCart();
    publish();
  }

  function change(id: number, delta: number) {
    const line = server.find((l) => l.id === id);
    if (!line) return;
    const quantity = shownQuantity(line) + delta;
    if (quantity < 0) return;
    const entry: Change = { quantity, fetchSeq: null };
    const list = changes.get(id) ?? [];
    list.push(entry);
    changes.set(id, list);
    savesInAir++;
    failure = '';
    publish();
    setQuantity(id, quantity).then(
      () => {
        savesInAir--;
        entry.fetchSeq = fetchSeq + 1;
        readCart();
        publish();
      },
      (e: unknown) => {
        savesInAir--;
        failure = `could not save: ${messageOf(e)}`;
        // Back to what the server last gave for the line (or the earlier change still standing).
        const current = changes.get(id);
        if (current) {
          const i = current.indexOf(entry);
          if (i >= 0) current.splice(i, 1);
          if (current.length === 0) changes.delete(id);
        }
        publish();
      },
    );
  }

  onSettled(() => {
    readCart();
  });

  const total = createMemo(() => view().lines.reduce((sum, line) => sum + line.price * line.quantity, 0));
  const count = createMemo(() => view().lines.reduce((sum, line) => sum + line.quantity, 0));

  return (
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">
        <Switch
          fallback={
            <ul>
              <For each={view().lines} keyed={(line) => line.id}>
                {(line) => (
                  <li>
                    <span data-testid="line">
                      {line().title} x{line().quantity} {money(line().price * line().quantity)}
                    </span>{' '}
                    <button type="button" data-testid="more" aria-label="more" onClick={() => change(line().id, 1)}>
                      +
                    </button>
                    <button type="button" data-testid="less" aria-label="less" onClick={() => change(line().id, -1)}>
                      -
                    </button>
                  </li>
                )}
              </For>
            </ul>
          }
        >
          <Match when={view().phase === 'loading'}>
            <p>loading cart</p>
          </Match>
          <Match when={view().phase === 'error'}>
            <p>cart error: {view().loadError}</p>
            <button type="button" data-testid="retry-cart" onClick={load}>
              Retry
            </button>
          </Match>
          <Match when={view().lines.length === 0}>
            <p>cart is empty</p>
          </Match>
        </Switch>
      </section>
      <p data-testid="total">Total: {money(total())}</p>
      <p data-testid="count">
        {count()} {count() === 1 ? 'item' : 'items'}
      </p>
      <p data-testid="status" role="status">
        {view().status}
      </p>
      <button type="button" data-testid="refresh" onClick={load}>
        Refresh
      </button>
    </main>
  );
}
