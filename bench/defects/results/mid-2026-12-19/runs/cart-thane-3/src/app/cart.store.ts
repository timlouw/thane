import { action, computed } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => fetchCart());

export const lines = () => (cart() ?? []).filter((line) => line.quantity > 0);
export const total = () => lines().reduce((sum, line) => sum + line.price * line.quantity, 0);
export const count = () => lines().reduce((sum, line) => sum + line.quantity, 0);

export const change = action(async (id: number, quantity: number) => {
  cart.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)), { key: id });
  await setQuantity(id, quantity);
  cart.reload();
});
