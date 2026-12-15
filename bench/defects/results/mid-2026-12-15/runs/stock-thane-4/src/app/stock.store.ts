import { computed, effect, onCleanup, signal } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

export type Product = { id: number; title: string };

export const products = computed(async () => fetchProducts());

export const picked = signal<Product | undefined>(undefined);
export const paused = signal(false);
export const stock = signal<number | undefined>(undefined);
export const updates = signal(0);

const pickedId = computed(() => picked()?.id);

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

export const stockText = () => {
  const n = stock();
  return n === undefined ? 'stock: …' : n === 0 ? 'stock: sold out' : `stock: ${n}`;
};
export const updatesText = () => (updates() === 1 ? '1 update' : `${updates()} updates`);
export const low = computed(() => {
  const n = stock();
  return n !== undefined && n >= 1 && n <= 3;
});

effect(() => {
  const id = pickedId();
  if (id === undefined || paused()) return;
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
