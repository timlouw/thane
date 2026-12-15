import { computed, effect, onCleanup, signal } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const products = computed(async () => fetchProducts());

export const picked = signal<Product | undefined>(undefined);
export const paused = signal(false);
export const stock = signal<number | undefined>(undefined);
export const updates = signal(0);

export const pick = (product: Product) => {
  if (picked()?.id === product.id) return;
  stock(undefined);
  updates(0);
  paused(false);
  picked(product);
};

export const close = () => {
  picked(undefined);
  paused(false);
  stock(undefined);
  updates(0);
};

export const togglePause = () => paused(!paused());

effect(() => {
  const product = picked();
  if (product === undefined || paused()) return;
  let open = true;
  const stop = watchStock(product.id, (figure) => {
    if (!open) return;
    stock(figure);
    updates(updates() + 1);
  });
  onCleanup(() => {
    open = false;
    stop();
  });
});

export const stockText = () => {
  const n = stock();
  return n === undefined ? 'stock: …' : n === 0 ? 'stock: sold out' : `stock: ${n}`;
};
export const updatesText = () => (updates() === 1 ? '1 update' : `${updates()} updates`);
export const low = () => {
  const n = stock();
  return n !== undefined && n >= 1 && n <= 3;
};

export const errorMessage = () => {
  const e: unknown = products.error();
  return e instanceof Error ? e.message : String(e);
};
