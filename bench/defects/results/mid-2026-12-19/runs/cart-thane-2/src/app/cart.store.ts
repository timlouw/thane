import { action, computed } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => await fetchCart());

export const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

export const change = action(async (id: number, quantity: number) => {
  cart.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)), { key: id });
  await setQuantity(id, quantity);
});

export const status = () =>
  change.pending()
    ? 'saving'
    : change.error()
      ? `could not save: ${change.error()?.message}`
      : cart.error()
        ? `could not refresh: ${cart.error()?.message}`
        : '';
