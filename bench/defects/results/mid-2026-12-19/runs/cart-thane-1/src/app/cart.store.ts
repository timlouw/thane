import { action, computed } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => fetchCart());

export const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
export const total = () => `Total: R${lines().reduce((sum, line) => sum + line.price * line.quantity, 0).toFixed(2)}`;
export const count = () => {
  const n = lines().reduce((sum, line) => sum + line.quantity, 0);
  return n === 1 ? '1 item' : `${n} items`;
};
export const money = (value: number) => `R${value.toFixed(2)}`;

export const change = action(async (id: number, quantity: number) => {
  cart.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)), { key: id });
  await setQuantity(id, quantity);
});

export const status = () =>
  change.pending()
    ? 'saving'
    : change.error()
      ? `could not save: ${change.error()?.message}`
      : cart.error() && cart() !== undefined
        ? `could not refresh: ${cart.error()?.message}`
        : '';
