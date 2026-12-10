// The catalogue's state: the category, the list of its products and the selected product's detail.
import { computed, effect, signal } from 'thane';
import { fetchProduct, fetchProducts, type Category, type Product, type ProductDetail } from '../api.js';

export const category = signal<Category>('all');
export const selected = signal<number | null>(null);

export const money = (price: number) => `R${price.toFixed(2)}`;
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// The list's load. Each run is for the category it was started with; a run that is overtaken never shows.
export const products = computed(async () => {
  const asked = category();
  return { category: asked, items: await fetchProducts(asked) };
});

// The rows the list shows now: undefined while it loads, after a failure, or while the answer is not the current one's
const listAnswer = computed(() => {
  const answer = products();
  if (products.loading() || products.error() !== undefined) return undefined;
  if (answer === undefined || answer.category !== category()) return undefined;
  return answer.items;
});

export const rows = computed<Product[]>(() => listAnswer() ?? []);
export const listFailed = computed(() => !products.loading() && products.error() !== undefined);
export const listErrorText = computed(() => messageOf(products.error()));
export const listEmpty = computed(() => {
  const items = listAnswer();
  return items !== undefined && items.length === 0;
});
export const countText = computed(() => {
  const n = rows().length;
  return `${n} ${n === 1 ? 'product' : 'products'}`;
});

// The detail's load, for the id selected when it started. An answer for another id is never shown.
export const detail = computed(async () => {
  const id = selected();
  if (id === null) return null;
  return { id, product: await fetchProduct(id) };
});

export const shownDetail = computed<ProductDetail | null>(() => {
  const id = selected();
  const answer = detail();
  if (id === null || detail.loading() || detail.error() !== undefined) return null;
  if (answer === undefined || answer === null || answer.id !== id) return null;
  return answer.product;
});

export const detailMessage = computed(() => {
  const id = selected();
  if (id === null) return 'select a product';
  if (detail.loading()) return `loading #${id}`;
  if (detail.error() !== undefined) return `detail error: ${messageOf(detail.error())}`;
  const answer = detail();
  if (answer !== undefined && answer !== null && answer.id === id && answer.product === null) {
    return `detail error: product #${id} not found`;
  }
  return '';
});

// When the list shows rows and the selected product is not among them, nothing is selected any more
effect(() => {
  const id = selected();
  const items = listAnswer();
  if (id !== null && items !== undefined && !items.some((product) => product.id === id)) selected(null);
});
