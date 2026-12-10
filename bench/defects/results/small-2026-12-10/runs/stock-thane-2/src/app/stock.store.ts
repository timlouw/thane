import { batch, computed, effect, onCleanup, signal, untrack } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

// The product list: loaded when first read; `products.reload()` asks again
export const products = computed(async () => fetchProducts());

export const productsError = () => {
  const error = products.error();
  return error instanceof Error ? error.message : String(error);
};

export const picked = signal<Product | null>(null);
export const paused = signal(false);
export const stock = signal<number | null>(null); // the latest figure of the picked product
export const updates = signal(0); // figures received for the picked product

export const low = computed(() => {
  const latest = stock();
  return latest !== null && latest >= 1 && latest <= 3;
});

export const stockText = () => {
  const latest = stock();
  if (latest === null) return 'stock: …';
  return latest === 0 ? 'stock: sold out' : `stock: ${latest}`;
};

export const updateText = () => `${updates()} ${updates() === 1 ? 'update' : 'updates'}`;

export const pick = (product: Product) => {
  if (picked()?.id === product.id) return;
  batch(() => {
    picked(product);
    paused(false);
    stock(null);
    updates(0);
  });
};

export const closePanel = () => picked(null);

export const togglePause = () => paused(!paused());

// The one feed: open while a product is picked and not paused; a change of product or pause closes the old one
effect(() => {
  const product = picked();
  if (product === null || paused()) return;
  const id = product.id;
  const stop = untrack(() =>
    watchStock(id, (figure) => {
      if (picked()?.id !== id) return; // a figure only ever goes to the product it belongs to
      untrack(() => {
        stock(figure);
        updates(updates() + 1);
      });
    }),
  );
  onCleanup(stop);
});
