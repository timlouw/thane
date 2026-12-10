// The cart's state and its saves. What the page shows is the server's last answer with the user's changes laid over it.
import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

/** A line as the page shows it */
export type Shown = { id: number; text: string; quantity: number; lineCents: number };

/**
 * A product the user changed: the quantity the page shows for it, while saves are in the air and until the cart read
 * after the latest accepted save has arrived. `failed` is whether the latest change was declined; `readAt` is the
 * read that must arrive for the hold to end.
 */
type Hold = { quantity: number; saves: number; failed: boolean; readAt: number };
type First = 'loading' | 'ready' | 'failed';

const cents = (price: number) => Math.round(price * 100);
const money = (value: number) => `R${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The lines of the latest cart read that arrived, with the quantity an accepted save gave */
const base = signal<CartLine[]>([]);
const holds = signal<ReadonlyMap<number, Hold>>(new Map());
/** the saves in the air */
const saving = signal(0);
/** the message of the last failure that the status shows */
const failure = signal('');
/** the first load: `loading` until its answer, `failed` when it failed */
export const first = signal<First>('loading');
export const firstError = signal('');

/** reads asked so far: each read takes the next number */
let reads = 0;
/** the number of the latest read whose answer was applied; older answers are left out */
let applied = 0;
/** per product: the number of its latest change, and of the latest change the server accepted */
const issued = new Map<number, number>();
const accepted = new Map<number, number>();

const setHold = (id: number, hold: Hold | undefined) => {
  const next = new Map(holds());
  if (hold) next.set(id, hold);
  else next.delete(id);
  holds(next);
};

// A change's save has ended: `read` is the read it asked for when the server accepted it, 0 when it was declined
const settle = (id: number, change: number, ok: boolean, read: number) => {
  const hold = holds().get(id);
  saving(saving() - 1);
  if (!hold) return;
  const failed = change === issued.get(id) ? !ok : hold.failed;
  const readAt = ok ? read : hold.readAt;
  const saves = hold.saves - 1;
  if (saves === 0 && (failed || applied >= readAt)) setHold(id, undefined);
  else setHold(id, { quantity: hold.quantity, saves, failed, readAt });
};

const loadCart = action(async (asked: number) => {
  try {
    const cart = await fetchCart();
    if (asked < applied) return;
    applied = asked;
    base(cart);
    first('ready');
    const next = new Map(holds());
    for (const [id, hold] of next) if (hold.saves === 0 && hold.readAt <= asked) next.delete(id);
    holds(next);
  } catch (error) {
    if (asked < applied) return;
    if (first() === 'ready') failure(`could not refresh: ${messageOf(error)}`);
    else {
      firstError(messageOf(error));
      first('failed');
    }
    throw error;
  }
});

const save = action(async (id: number, quantity: number, change: number) => {
  let given: number;
  try {
    given = (await setQuantity(id, quantity)).quantity;
  } catch (error) {
    settle(id, change, false, 0);
    failure(`could not save: ${messageOf(error)}`);
    throw error;
  }
  if (change > (accepted.get(id) ?? 0)) {
    accepted.set(id, change);
    base(base().map((line) => (line.id === id ? { ...line, quantity: given } : line)));
  }
  const asked = ++reads;
  settle(id, change, true, asked);
  await loadCart(asked);
});

/** Shows the cart again; the lines stay until the answer arrives */
export const refresh = () => {
  failure('');
  if (first() !== 'ready') {
    first('loading');
    firstError('');
  }
  void loadCart(++reads);
};

/** Adds `delta` to a product's quantity: shown at once, then saved */
export const change = (id: number, delta: number) => {
  const hold = holds().get(id);
  const line = base().find((known) => known.id === id);
  const quantity = (hold?.quantity ?? line?.quantity ?? 0) + delta;
  const turn = (issued.get(id) ?? 0) + 1;
  issued.set(id, turn);
  failure('');
  saving(saving() + 1);
  setHold(id, { quantity, saves: (hold?.saves ?? 0) + 1, failed: false, readAt: hold?.readAt ?? 0 });
  void save(id, quantity, turn);
};

export const lines = computed((): Shown[] =>
  base()
    .map((line) => {
      const quantity = holds().get(line.id)?.quantity ?? line.quantity;
      const lineCents = cents(line.price) * quantity;
      return { id: line.id, text: `${line.title} x${quantity} ${money(lineCents)}`, quantity, lineCents };
    })
    .filter((line) => line.quantity > 0),
);

export const totalText = computed(
  () => `Total: ${money(lines().reduce((sum, line) => sum + line.lineCents, 0))}`,
);
export const countText = computed(() => {
  const items = lines().reduce((sum, line) => sum + line.quantity, 0);
  return items === 1 ? '1 item' : `${items} items`;
});
export const statusText = computed(() => (saving() > 0 ? 'saving' : failure()));
export const isEmpty = computed(() => first() === 'ready' && lines().length === 0);
/** A save or a read whose function threw: the failure is also in `statusText`, here so that its `error()` is read */
export const threw = computed(() => save.error() !== undefined || loadCart.error() !== undefined);
