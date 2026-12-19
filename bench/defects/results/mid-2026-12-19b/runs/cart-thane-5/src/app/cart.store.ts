import { action, computed } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => await fetchCart());

export const save = action(async (id: number, quantity: number) => {
  cart.optimistic(
    (rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)),
    { key: id },
  );
  await setQuantity(id, quantity);
  cart.reload();
});

const rows = () => cart() ?? [];
export const lines = computed(() => rows().filter((row) => row.quantity > 0));
export const total = () => `Total: R${rows().reduce((sum, row) => sum + row.price * row.quantity, 0).toFixed(2)}`;
export const count = () => {
  const n = rows().reduce((sum, row) => sum + row.quantity, 0);
  return `${n} ${n === 1 ? 'item' : 'items'}`;
};
export const status = () => {
  if (save.pending()) return 'saving';
  const failed = save.error();
  if (failed) return `could not save: ${failed.message}`;
  const refresh = cart.error();
  if (refresh && cart() !== undefined) return `could not refresh: ${refresh.message}`;
  return '';
};
