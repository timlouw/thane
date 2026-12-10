import { computed, effect, signal } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category, Product, ProductDetail } from '../api.js';

export const categories: Category[] = ['all', 'mugs', 'shirts'];

export const category = signal<Category>('all');
export const selectedId = signal<number | null>(null);

export const price = (value: number) => `R${value.toFixed(2)}`;
export const messageOf = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure));

// The list of the current category: the newest run wins, so an answer for another category never shows
export const products = computed(async () => {
  const asked = category();
  const items: Product[] = await fetchProducts(asked);
  return { category: asked, items };
});

// The rows the list shows now: none while loading or failed
export const rows = computed((): Product[] => {
  if (products.error() !== undefined || products.loading()) return [];
  const loaded = products();
  return loaded !== undefined && loaded.category === category() ? loaded.items : [];
});

export const countText = () => {
  const n = rows().length;
  return `${n} ${n === 1 ? 'product' : 'products'}`;
};

// The detail of the selected product
export const detail = computed(async () => {
  const id = selectedId();
  if (id === null) return undefined;
  const product: ProductDetail | null = await fetchProduct(id);
  return { id, product };
});

export const select = (id: number) => selectedId(id);
export const choose = (next: Category) => category(next);

// The selection follows the list: when the list shows a category's rows without the selected product, nothing is selected
effect(() => {
  if (products.error() !== undefined || products.loading()) return;
  const loaded = products();
  if (loaded === undefined || loaded.category !== category()) return;
  const id = selectedId();
  if (id !== null && !loaded.items.some((item) => item.id === id)) selectedId(null);
});
