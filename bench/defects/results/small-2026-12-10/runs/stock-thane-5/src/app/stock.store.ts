// The stock watcher's state. One effect owns the feed: it is open for the picked product while the panel is not paused,
// and closed (by its cleanup) before every change of that and when nothing is picked.
import { batch, computed, effect, onCleanup, signal } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const products = computed(async () => fetchProducts());

export const picked = signal<Product | null>(null);
export const paused = signal(false);
export const stock = signal<number | null>(null);
export const updates = signal(0);

export const lowStock = computed(() => {
  const latest = stock();
  return latest !== null && latest >= 1 && latest <= 3;
});

export const stockText = () => {
  const latest = stock();
  if (latest === null) return 'stock: …';
  return latest === 0 ? 'stock: sold out' : `stock: ${latest}`;
};

export const updatesText = () => (updates() === 1 ? '1 update' : `${updates()} updates`);

export const failure = () => {
  const error = products.error();
  return error instanceof Error ? error.message : 'unknown error';
};

effect(() => {
  const product = picked();
  if (product === null || paused()) return;
  const id = product.id;
  const close = watchStock(id, (value) => {
    if (picked()?.id !== id) return; // a figure is only for the product the panel shows
    batch(() => {
      stock(value);
      updates(updates() + 1);
    });
  });
  onCleanup(close);
});

const reset = (next: Product | null) =>
  batch(() => {
    picked(next);
    paused(false);
    stock(null);
    updates(0);
  });

export const pick = (product: Product) => {
  if (picked()?.id !== product.id) reset(product);
};

export const close = () => reset(null);

export const togglePause = () => paused(!paused());
