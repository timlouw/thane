import { action, computed } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => await fetchCart());

export const save = action(async (id: number, quantity: number) => {
  cart.optimistic(
    (rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)),
    { key: id },
  );
  await setQuantity(id, quantity);
});

export const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

import { signal } from 'thane';

const lastKind = signal<'save' | 'refresh'>('refresh');
export const change = (id: number, quantity: number) => {
  lastKind('save');
  save(id, quantity);
};
export const refresh = () => {
  lastKind('refresh');
  cart.reload();
};
export const status = computed(() => {
  if (save.pending()) return 'saving';
  if (lastKind() === 'save' && save.error()) return `could not save: ${save.error()?.message}`;
  if (cart() && cart.error()) return `could not refresh: ${cart.error()?.message}`;
  return '';
});
