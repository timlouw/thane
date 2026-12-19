import { computed, effect, onCleanup, signal } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

export type Product = { id: number; title: string };

export const products = computed(async () => await fetchProducts());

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

export const low = computed(() => {
  const n = stock();
  return n !== undefined && n >= 1 && n <= 3;
});

export const stockText = () => {
  const n = stock();
  return n === undefined ? '…' : n === 0 ? 'sold out' : String(n);
};

export const updatesText = () => (updates() === 1 ? '1 update' : `${updates()} updates`);

effect(() => {
  const product = picked();
  if (!product || paused()) return;
  const id = product.id;
  let open = true;
  const stop = watchStock(id, (n) => {
    if (!open) return;
    stock(n);
    updates(updates() + 1);
  });
  onCleanup(() => {
    open = false;
    stop();
  });
});
