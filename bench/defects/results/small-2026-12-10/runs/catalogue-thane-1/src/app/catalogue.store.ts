import { computed, signal } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

export const category = signal<Category>('all');
export const selectedId = signal<number | null>(null);

export const money = (price: number) => `R${price.toFixed(2)}`;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

// The list of the current category. A newer run wins, so only the answer for the current category shows
export const list = computed(async () => fetchProducts(category()));

// The detail of the selected product, with the id it answers for
export const detail = computed(async () => {
  const id = selectedId();
  if (id === null) return null;
  return { id, product: await fetchProduct(id) };
});

// The rows the list shows now: none while it loads or has failed
export const rows = computed(() => (list.loading() || list.error() ? [] : (list() ?? [])));
export const countText = computed(() => {
  const n = rows().length;
  return n === 1 ? '1 product' : `${n} products`;
});
export const listLoadingText = computed(() => (list.loading() ? `loading ${category()}` : null));
export const listErrorText = computed(() => {
  const error = list.error();
  return !list.loading() && error ? `list error: ${message(error)}` : null;
});
export const noProducts = computed(() => !list.loading() && !list.error() && list() !== undefined && rows().length === 0);

// The answer for the selection, once it has arrived: never one for a product selected before
const detailNow = computed(() => {
  const answer = detail();
  const id = selectedId();
  if (id === null || detail.loading() || detail.error() || !answer || answer.id !== id) return null;
  return answer;
});
export const detailSelectText = computed(() => (selectedId() === null ? 'select a product' : null));
export const detailLoadingText = computed(() => {
  const id = selectedId();
  return id !== null && detail.loading() ? `loading #${id}` : null;
});
export const detailProduct = computed(() => detailNow()?.product ?? null);
export const detailErrorText = computed(() => {
  const answer = detailNow();
  if (answer && answer.product === null) return `detail error: product #${answer.id} not found`;
  const error = detail.error();
  return selectedId() !== null && !detail.loading() && error ? `detail error: ${message(error)}` : null;
});
