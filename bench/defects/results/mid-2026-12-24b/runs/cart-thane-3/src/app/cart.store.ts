import { action, computed, effect, signal, untrack } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => await fetchCart());
export const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

// The last failure, until the next change or refresh starts
const failure = signal<{ error: Error; saving: boolean } | undefined>(undefined);

/** Settles when every save made for a line so far has been answered */
const answered = new Map<number, Promise<unknown>>();

const save = action(async (id: number, quantity: number) => {
  cart.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)), { key: id });
  const earlier = answered.get(id);
  const mine = setQuantity(id, quantity);
  answered.set(id, Promise.allSettled([earlier, mine]));
  await mine; // a declined save gives up its quantity at once
  // An accepted one keeps it until the earlier saves of the line are answered too, so that the cart read
  // which replaces it comes after all of them
  await earlier;
});

effect(() => {
  const error = save.error();
  if (error) failure({ error, saving: true });
});
effect(() => {
  const error = cart.error();
  // A failed first load is shown in place of the cart, not as a failed refresh
  if (error && untrack(() => cart()) !== undefined) failure({ error, saving: false });
});

export const status = computed(() => {
  if (save.pending()) return 'saving';
  const last = failure();
  if (!last) return '';
  if (last.saving) return `could not save: ${last.error.message}`;
  // A later read of the cart has started since, also one that follows a save
  return cart.error() === last.error ? `could not refresh: ${last.error.message}` : '';
});

export const change = (id: number, quantity: number) => {
  failure(undefined);
  save(id, quantity);
};

export const refresh = () => {
  failure(undefined);
  cart.reload();
};
