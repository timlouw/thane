import { computed, effect, signal } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

export const category = signal<Category>('all');
export const selectedId = signal<number | null>(null);

export const list = computed(async () => {
  return await fetchProducts(category());
});

export const detail = computed(async () => {
  const id = selectedId();
  if (id === null) return null;
  const found = await fetchProduct(id);
  if (found === null) throw new Error(`product #${id} not found`);
  return found;
});

export const rows = () => (list.loading() || list.error() ? [] : (list() ?? []));
export const countText = () => {
  const n = rows().length;
  return n === 1 ? '1 product' : `${n} products`;
};

effect(() => {
  if (list.loading() || list.error()) return;
  const items = list();
  if (items === undefined) return;
  const id = selectedId();
  if (id !== null && !items.some((p) => p.id === id)) selectedId(null);
});
