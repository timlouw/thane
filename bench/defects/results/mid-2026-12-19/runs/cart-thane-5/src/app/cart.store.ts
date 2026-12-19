import { action, computed } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => await fetchCart());

export const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));

export const total = () => {
  const sum = lines().reduce((acc, line) => acc + Math.round(line.price * 100) * line.quantity, 0);
  return `Total: R${(sum / 100).toFixed(2)}`;
};

export const count = () => {
  const n = lines().reduce((acc, line) => acc + line.quantity, 0);
  return n === 1 ? '1 item' : `${n} items`;
};

export const change = action(async (id: number, quantity: number) => {
  cart.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)), { key: id });
  await setQuantity(id, quantity);
});

export const status = () => {
  if (change.pending()) return 'saving';
  const saveError = change.error();
  if (saveError) return `could not save: ${saveError.message}`;
  const refreshError = cart.error();
  if (refreshError && cart() !== undefined) return `could not refresh: ${refreshError.message}`;
  return '';
};
