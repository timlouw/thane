import { computed, effect, signal, untrack } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category, Product } from '../api.js';

export const category = signal<Category>('all');
export const selectedId = signal<number | null>(null);

export const price = (value: number) => `R${value.toFixed(2)}`;
export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

// The products of the current category: a newer run (category change or retry) drops the older answer
export const products = computed(async () => {
  const wanted = category();
  return await fetchProducts(wanted);
});

/** True when the list shows the answer for the current category */
export const listReady = computed(() => {
  // Both read every time, so the list's failure is always followed
  const failed = products.error() !== undefined;
  const loading = products.loading();
  return !failed && !loading;
});

/** The rows the list shows now */
export const rows = computed<Product[]>(() => (listReady() ? (products() ?? []) : []));

export const countText = computed(() => `${rows().length} ${rows().length === 1 ? 'product' : 'products'}`);

// The detail of the selected product
export const detail = computed(async () => {
  const id = selectedId();
  if (id === null) return null;
  return await fetchProduct(id);
});

// The selection follows the list: once the list shows a category's rows without the selected product, nothing is
// selected any more. While the list is loading or has failed, the selection stays.
effect(() => {
  if (!listReady()) return;
  const shown = rows();
  const id = untrack(() => selectedId());
  if (id !== null && !shown.some((product) => product.id === id)) selectedId(null);
});
