import { action, computed, effect, signal } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

export const cart = computed(async () => (await fetchCart()) as CartLine[]);

export const save = action(async (id: number, quantity: number) => {
  cart.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)), { key: id });
  await setQuantity(id, quantity);
});

export const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
export const total = () => 'Total: R' + lines().reduce((sum, line) => sum + line.price * line.quantity, 0).toFixed(2);
export const count = () => {
  const n = lines().reduce((sum, line) => sum + line.quantity, 0);
  return n === 1 ? '1 item' : `${n} items`;
};

const failure = signal('');
effect(() => {
  const error = save.error();
  if (error) failure(`could not save: ${error.message}`);
});
effect(() => {
  const error = cart.error();
  if (error && cart() !== undefined) failure(`could not refresh: ${error.message}`);
});
effect(() => {
  if (save.pending() || cart.loading()) failure('');
});
export const status = () => (save.pending() ? 'saving' : failure());
