import { action, computed, effect, signal, untrack } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => await fetchCart());
export const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

// The message of the last failure, until the next change or refresh
const failure = signal('');

export const save = action(async (id: number, quantity: number) => {
  failure('');
  cart.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)), { key: id });
  await setQuantity(id, quantity);
});

export const status = computed(() => (save.pending() ? 'saving' : failure()));

effect(() => {
  const error = save.error();
  if (error) failure(`could not save: ${error.message}`);
});

// A failed read of a loaded cart is a failed refresh; a newer read takes its message away
effect(() => {
  const error = cart.error();
  untrack(() => {
    if (error && cart()) failure(`could not refresh: ${error.message}`);
    else if (failure().startsWith('could not refresh')) failure('');
  });
});

export const change = (id: number, delta: number) => {
  const line = lines().find((line) => line.id === id);
  if (line) save(id, line.quantity + delta);
};

export const refresh = () => {
  failure('');
  cart.reload();
};
