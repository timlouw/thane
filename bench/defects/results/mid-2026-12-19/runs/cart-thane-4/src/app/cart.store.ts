import { action, computed } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => fetchCart());

export const change = action(async (id: number, quantity: number) => {
  cart.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)), { key: id });
  await setQuantity(id, quantity);
  cart.reload();
});

export const lines = () => (cart() ?? []).filter((row) => row.quantity > 0);
export const total = () => lines().reduce((sum, row) => sum + row.price * row.quantity, 0);
export const count = () => lines().reduce((sum, row) => sum + row.quantity, 0);
export const status = () =>
  change.pending()
    ? 'saving'
    : change.error()
      ? `could not save: ${change.error()?.message}`
      : cart.error() && cart()
        ? `could not refresh: ${cart.error()?.message}`
        : '';
