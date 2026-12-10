import { computed, effect, signal } from 'thane';
import { fetchProduct, fetchProducts, type Category, type Product, type ProductDetail } from '../api.js';

export const money = (price: number) => `R${price.toFixed(2)}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const category = signal<Category>('all');
export const selected = signal<number | null>(null);

// The list. A run that throws is the async computed's error; its value records the category it was asked for, so
// an answer is only shown for the current category.
type ListAnswer = { category: Category; products: Product[] };

export const products = computed(async (): Promise<ListAnswer> => {
  const asked = category(); // read before the await, so the run is for the category it started with
  return { category: asked, products: await fetchProducts(asked) };
});

export const listState = computed(() => {
  if (products.loading()) return 'loading';
  if (products.error()) return 'failed';
  const answer = products();
  return answer === undefined || answer.category !== category() ? 'loading' : 'ready';
});
export const listError = computed(() => {
  const error = products.error();
  return error ? messageOf(error) : '';
});
// The rows the list shows now: none while loading, failed or for another category
export const rows = computed(() => {
  const answer = products();
  return listState() === 'ready' && answer !== undefined ? answer.products : [];
});
export const count = computed(() => rows().length);

// The detail, for the selected product: null when nothing is selected
type DetailAnswer = { id: number; product: ProductDetail | null };

export const detail = computed(async (): Promise<DetailAnswer | null> => {
  const id = selected();
  if (id === null) return null;
  return { id, product: await fetchProduct(id) };
});

export const product = computed(() => {
  const id = selected();
  if (id === null || detail.loading() || detail.error()) return undefined;
  const answer = detail();
  return answer?.id === id ? (answer.product ?? undefined) : undefined;
});

// The detail's text when it shows no product
export const detailText = computed(() => {
  const id = selected();
  if (id === null) return 'select a product';
  if (detail.loading()) return `loading #${id}`;
  const error = detail.error();
  if (error) return `detail error: ${messageOf(error)}`;
  const answer = detail();
  if (answer === undefined || answer === null || answer.id !== id) return `loading #${id}`;
  return answer.product === null ? `detail error: product #${id} not found` : '';
});

// The selection follows the list: once the list shows its rows, a selected product that is not among them is dropped
effect(() => {
  const id = selected();
  if (listState() === 'ready' && id !== null && !rows().some((row) => row.id === id)) selected(null);
});
