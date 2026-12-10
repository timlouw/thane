// The catalogue's state: the category, its product list, and the selected product's detail.
import { computed, effect, signal } from 'thane';
import { fetchProduct, fetchProducts, type Category, type Product, type ProductDetail } from '../api.js';

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const price = (value: number): string => `R${value.toFixed(2)}`;

export const category = signal<Category>('all');
export const selected = signal<number | undefined>(undefined);

// The list's answer, kept with the category it was asked for, so that only the current category's answer shows
export const products = computed(async () => {
  const wanted = category();
  return { category: wanted, rows: await fetchProducts(wanted) };
});

/** The rows of the current category once its answer has come; undefined while the list loads or has failed */
export const listRows = computed((): Product[] | undefined => {
  if (products.loading() || products.error() !== undefined) return undefined;
  const answer = products();
  return answer !== undefined && answer.category === category() ? answer.rows : undefined;
});

export const listLoadingText = computed(() => (products.loading() ? `loading ${category()}` : undefined));

export const listError = computed(() => {
  if (products.loading()) return undefined;
  const error = products.error();
  return error === undefined ? undefined : `list error: ${messageOf(error)}`;
});

export const countText = computed(() => {
  const count = listRows()?.length ?? 0;
  return count === 1 ? '1 product' : `${count} products`;
});

// The selection follows the list: once the current category's rows are in, a selected product not among them goes
effect(() => {
  const rows = listRows();
  if (rows !== undefined && selected() !== undefined && !rows.some((product) => product.id === selected())) {
    selected(undefined);
  }
});

// The detail of the selected product; its answer is kept with the id it was asked for
export const detailLoad = computed(async () => {
  const id = selected();
  if (id === undefined) return undefined;
  return { id, product: await fetchProduct(id) };
});

type Detail =
  | { status: 'none' }
  | { status: 'loading'; id: number }
  | { status: 'failed'; message: string }
  | { status: 'missing'; id: number }
  | { status: 'product'; product: ProductDetail };

const detail = computed((): Detail => {
  const id = selected();
  if (id === undefined) return { status: 'none' };
  if (detailLoad.loading()) return { status: 'loading', id };
  const error = detailLoad.error();
  if (error !== undefined) return { status: 'failed', message: messageOf(error) };
  const answer = detailLoad();
  if (answer === undefined || answer.id !== id) return { status: 'loading', id };
  if (answer.product === null) return { status: 'missing', id };
  return { status: 'product', product: answer.product };
});

export const detailText = computed(() => {
  const state = detail();
  if (state.status === 'none') return 'select a product';
  if (state.status === 'loading') return `loading #${state.id}`;
  if (state.status === 'missing') return `detail error: product #${state.id} not found`;
  if (state.status === 'failed') return `detail error: ${state.message}`;
  return undefined;
});

export const shownProduct = computed(() => {
  const state = detail();
  return state.status === 'product' ? state.product : undefined;
});
