import { action, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

type Line = { id: number; title: string; price: number; quantity: number };

// What a failed job throws: a save the server declined, or a read that failed
class Failed extends Error {
  constructor(
    readonly kind: 'save' | 'read',
    message: string,
  ) {
    super(message);
  }
}
// A job runs one save or one read of the cart
type Job = { kind: 'save'; id: number; quantity: number } | { kind: 'read'; stamp: number };

const cents = (price: number) => Math.round(price * 100);
const money = (amount: number) => `R${(amount / 100).toFixed(2)}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const App = defineComponent(() => {
  // The lines as the server last gave them (quantity included)
  const lines = signal<Line[]>([]);
  // The quantities the user chose, for lines whose saves or the read after them are not settled. They win over lines.
  const chosen = signal<Map<number, number>>(new Map());
  const loaded = signal(false);
  // Saves in the air, in total
  const inFlight = signal(0);

  // Plain bookkeeping, read and written only in the job and in the handlers
  let clock = 0; // orders requests: every read and every accepted save takes the next stamp
  let applied = 0; // the stamp of the newest read that has been applied or has failed
  const waiting = new Map<number, number>(); // saves in the air per line
  const accepted = new Map<number, number>(); // the stamp of each line's last accepted save

  // Drops the choices that a read stamped `stamp` has settled: nothing in the air for them, and their last save was
  // accepted before that read was asked
  const settle = (stamp: number) => {
    const next = new Map(chosen());
    for (const id of [...next.keys()]) {
      if (!waiting.has(id) && (accepted.get(id) ?? 0) < stamp) next.delete(id);
    }
    chosen(next);
  };

  // A save of a line has ended
  const leave = (id: number) => {
    const left = (waiting.get(id) ?? 1) - 1;
    if (left > 0) waiting.set(id, left);
    else waiting.delete(id);
    inFlight(inFlight() - 1);
  };

  // Every save and every read of the cart. A call never rejects: a failure is the action's error().
  const run = action(async (job: Job): Promise<void> => {
    if (job.kind === 'save') {
      let saved: { id: number; quantity: number };
      try {
        saved = await setQuantity(job.id, job.quantity);
      } catch (error) {
        leave(job.id);
        if (!waiting.has(job.id)) {
          const next = new Map(chosen());
          next.delete(job.id);
          chosen(next);
        }
        throw new Failed('save', messageOf(error));
      }
      leave(job.id);
      accepted.set(job.id, ++clock);
      lines(lines().map((line) => (line.id === job.id ? { ...line, quantity: saved.quantity } : line)));
      run({ kind: 'read', stamp: ++clock });
      return;
    }
    let cart: Line[];
    try {
      cart = await fetchCart();
    } catch (error) {
      if (job.stamp < applied) return;
      applied = job.stamp;
      settle(job.stamp);
      throw new Failed('read', messageOf(error));
    }
    if (job.stamp < applied) return;
    applied = job.stamp;
    lines(cart.map((line) => ({ id: line.id, title: line.title, price: line.price, quantity: line.quantity })));
    loaded(true);
    settle(job.stamp);
  });

  const quantityOf = (id: number) => chosen().get(id) ?? lines().find((line) => line.id === id)?.quantity ?? 0;

  const shown = computed(() =>
    lines()
      .map((line) => ({ ...line, quantity: chosen().get(line.id) ?? line.quantity }))
      .filter((line) => line.quantity > 0),
  );
  const label = (id: number) => {
    const line = shown().find((item) => item.id === id);
    return line === undefined ? '' : `${line.title} x${line.quantity} ${money(cents(line.price) * line.quantity)}`;
  };
  const total = computed(
    () => `Total: ${money(shown().reduce((sum, line) => sum + cents(line.price) * line.quantity, 0))}`,
  );
  const count = computed(() => {
    const items = shown().reduce((sum, line) => sum + line.quantity, 0);
    return `${items} ${items === 1 ? 'item' : 'items'}`;
  });
  // The message of a first load that failed, while there is no cart to show
  const loadFailure = computed(() => {
    const error = run.error();
    return !loaded() && error instanceof Failed && error.kind === 'read' ? error.message : null;
  });
  const cartText = computed(() => (loadFailure() === null ? 'loading cart' : `cart error: ${loadFailure()}`));
  // The last failure, until the next job starts (a change or a read)
  const statusText = computed(() => {
    if (inFlight() > 0) return 'saving';
    const error = run.error();
    if (!(error instanceof Failed)) return '';
    if (error.kind === 'save') return `could not save: ${error.message}`;
    return loaded() ? `could not refresh: ${error.message}` : '';
  });

  const change = (id: number, delta: number) => {
    const quantity = quantityOf(id) + delta;
    chosen(new Map(chosen()).set(id, quantity));
    waiting.set(id, (waiting.get(id) ?? 0) + 1);
    inFlight(inFlight() + 1);
    run({ kind: 'save', id, quantity });
  };

  const refresh = () => run({ kind: 'read', stamp: ++clock });

  return {
    template: html`
      <h1>Cart</h1>
      <div data-testid="cart">
        ${when(
          loaded(),
          html`<ul>
            ${repeat(
              shown(),
              (line) => html`<li>
                <span data-testid="line">${label(line.id)}</span>
                <button data-testid="more" @click=${() => change(line.id, 1)}>more</button>
                <button data-testid="less" @click=${() => change(line.id, -1)}>less</button>
              </li>`,
              { key: 'id', empty: html`<li>cart is empty</li>` },
            )}
          </ul>`,
          html`<p>${cartText()}</p>`,
        )}
        ${when(loadFailure() !== null, html`<button data-testid="retry-cart" @click=${refresh}>retry</button>`)}
      </div>
      <p data-testid="total">${total()}</p>
      <p data-testid="count">${count()}</p>
      <p data-testid="status">${statusText()}</p>
      <button data-testid="refresh" @click=${refresh}>refresh</button>
    `,
    onMount: () => {
      refresh();
    },
  };
});
