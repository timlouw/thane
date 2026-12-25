import { action, computed, effect, signal, untrack } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => await fetchCart());
export const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

/** the last failure, until the next change or refresh starts: SAVE (its message is change.error()) or a refresh's text */
const SAVE = 'save';
export const failure = signal('');

// a failed first load is shown in the cart, not as a failed refresh
effect(() => {
  const error = cart.error();
  if (error && untrack(() => cart()) !== undefined) failure(`could not refresh: ${error.message}`);
});

let changes = 0;
/** per line: its latest change, and the latest change the server declined while it was the latest */
const latest = new Map<number, number>();
const declined = new Map<number, number>();

export const change = action(async (id: number, step: number) => {
  const line = lines().find((line) => line.id === id);
  if (!line) return;
  const quantity = line.quantity + step;
  const mine = ++changes;
  let accepted = false;
  latest.set(id, mine);
  failure('');
  // A declined latest choice takes the line back to what the server gave, so an earlier choice
  // that the server has not accepted is not shown again
  cart.optimistic(
    (rows) =>
      accepted || mine > (declined.get(id) ?? 0)
        ? rows.map((row) => (row.id === id ? { ...row, quantity } : row))
        : rows,
    { key: id },
  );
  try {
    await setQuantity(id, quantity);
    accepted = true;
  } catch (error) {
    if (latest.get(id) === mine) declined.set(id, mine);
    failure(SAVE);
    throw error;
  }
});

export const refresh = () => {
  failure('');
  cart.reload();
};

export const status = computed(() => {
  if (change.pending()) return 'saving';
  return failure() === SAVE ? `could not save: ${change.error()?.message}` : failure();
});
