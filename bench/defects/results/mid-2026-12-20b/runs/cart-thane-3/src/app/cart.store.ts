import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export type Line = { id: number; title: string; price: number; quantity: number };

export const cart = computed(async () => (await fetchCart()) as Line[]);
export const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

export const inAir = signal(0);
export const saveFailure = signal('');

export const change = action(async (id: number, quantity: number) => {
  saveFailure('');
  inAir(inAir() + 1);
  cart.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)), {
    key: `quantity ${id}`,
  });
  try {
    await setQuantity(id, quantity);
  } catch (error) {
    saveFailure((error as Error).message);
    throw error;
  } finally {
    inAir(inAir() - 1);
  }
});

export const refresh = () => {
  saveFailure('');
  cart.reload();
};
