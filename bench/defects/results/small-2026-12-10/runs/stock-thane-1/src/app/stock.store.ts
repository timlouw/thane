import { batch, computed, effect, onCleanup, signal, untrack } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

// The product list: an async computed, so it is loaded (and reloaded) with products.reload()
export const products = computed(async (): Promise<Product[]> => fetchProducts());

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
// While a retry runs the page says loading, whatever the last attempt's error was
export const productsFailed = computed(() => !products.loading() && products.error() !== undefined);
export const productsStatus = () => {
  if (products.loading()) return 'loading products';
  const error = products.error();
  return error !== undefined ? `products error: ${message(error)}` : '';
};
export const productRows = () => products() ?? [];
export const titleOf = (id: number) => products()?.find((product) => product.id === id)?.title ?? '';

// The picked product, its figures, and whether its feed is paused
export const picked = signal<number | null>(null);
export const paused = signal(false);
export const stock = signal<number | null>(null);
export const updates = signal(0);

export const pick = (id: number) => {
  if (picked() === id) return;
  batch(() => {
    picked(id);
    paused(false);
    stock(null);
    updates(0);
  });
};
export const close = () => picked(null);
export const togglePause = () => paused(!paused());

export const stockText = () => {
  const latest = stock();
  if (latest === null) return 'stock: …';
  return latest === 0 ? 'stock: sold out' : `stock: ${latest}`;
};
export const updatesText = () => `${updates()} ${updates() === 1 ? 'update' : 'updates'}`;
export const low = computed(() => {
  const latest = stock();
  return latest !== null && latest >= 1 && latest <= 3;
});

// One feed at a time: the effect closes the feed of the previous product (or the paused one) before it opens another
effect(() => {
  const id = picked();
  if (id === null || paused()) return;
  let live = true;
  const closeFeed = watchStock(id, (latest) => {
    if (!live) return;
    stock(latest);
    updates(untrack(() => updates()) + 1);
  });
  onCleanup(() => {
    live = false;
    closeFeed();
  });
});
