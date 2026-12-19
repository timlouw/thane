import { action, computed } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => await fetchCart());

export const change = action(async (id: number, quantity: number) => {
  cart.optimistic((rows) => (rows ?? []).map((row) => (row.id === id ? { ...row, quantity } : row)), { key: id });
  await setQuantity(id, quantity);
  cart.reload();
});

export const lines = computed(() => (cart() ?? []).filter((row) => row.quantity > 0));
export const total = computed(() => lines().reduce((sum, row) => sum + row.price * row.quantity, 0));
export const count = computed(() => lines().reduce((sum, row) => sum + row.quantity, 0));

export const status = computed(() => {
  if (change.pending()) return 'saving';
  const saveError = change.error();
  if (saveError) return `could not save: ${saveError.message}`;
  const loadError = cart.error();
  if (loadError && cart() !== undefined) return `could not refresh: ${loadError.message}`;
  return '';
});
