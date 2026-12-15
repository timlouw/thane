import { computed, effect, signal } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

export const category = signal<Category>('all');
export const selected = signal<number | null>(null);

export const list = computed(async () => fetchProducts(category()));
export const detail = computed(async () => {
  const id = selected();
  if (id === null) return null;
  return fetchProduct(id);
});

export const rows = computed(() => {
  if (list.loading() || list.error()) return [];
  return list() ?? [];
});
export const count = () => {
  const n = rows().length;
  return n === 1 ? '1 product' : `${n} products`;
};
export const money = (n: number) => `R${n.toFixed(2)}`;
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

effect(() => {
  if (list.loading() || list.error()) return;
  const r = list();
  if (r === undefined) return;
  const id = untrackedSelected();
  if (id !== null && !r.some((p) => p.id === id)) selected(null);
});
function untrackedSelected() {
  return selected();
}
