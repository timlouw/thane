import { computed, effect, signal } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category, Product } from '../api.js';

export const category = signal<Category>('all');
export const selectedId = signal<number | null>(null);

// The list of the current category: a newer run overtakes an older one, so only the current category's answer shows
export const products = computed(async (signal) => {
  const current = category();
  if (signal.aborted) return undefined;
  return await fetchProducts(current);
});

// The detail of the selected product: likewise only the selected product's answer shows
export const detail = computed(async (signal) => {
  const id = selectedId();
  if (id === null || signal.aborted) return undefined;
  return await fetchProduct(id);
});

// Plain functions: a binding or an effect that calls one follows the signals it reads. Each reads the error first,
// so a failure is always followed by what shows it
export const listLoading = () => {
  const failed = products.error() !== undefined;
  return products.loading() || (products() === undefined && !failed);
};

export const listReady = () => {
  const failed = products.error() !== undefined;
  return !failed && !listLoading();
};

// The rows the list shows now: none while loading or failed
export const shownRows = (): Product[] => (listReady() ? (products() ?? []) : []);

export const detailLoading = () => {
  const failed = detail.error() !== undefined;
  return selectedId() !== null && (detail.loading() || (detail() === undefined && !failed));
};

export const countText = () => {
  const n = shownRows().length;
  return `${n} ${n === 1 ? 'product' : 'products'}`;
};

export const price = (value: number) => `R${value.toFixed(2)}`;

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const chooseCategory = (next: Category) => category(next);
export const select = (id: number) => selectedId(id);
export const retryList = () => products.reload();
export const retryDetail = () => detail.reload();

// The selection follows the list: once the list shows its rows, a product not among them is no longer selected.
// While it is loading or has failed the selection stays
effect(() => {
  if (!listReady()) return;
  const id = selectedId();
  if (id === null) return;
  if (!shownRows().some((product) => product.id === id)) selectedId(null);
});
