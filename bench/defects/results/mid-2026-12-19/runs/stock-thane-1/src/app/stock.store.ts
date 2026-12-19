import { batch, computed, effect, onCleanup, signal } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

export type Product = { id: number; title: string };

export const products = computed(async () => fetchProducts());

export const picked = signal<Product | undefined>(undefined);
export const paused = signal(false);
export const stock = signal<number | undefined>(undefined);
export const updates = signal(0);

export const pick = (product: Product) => {
  if (picked()?.id === product.id) return;
  batch(() => {
    picked(product);
    paused(false);
    stock(undefined);
    updates(0);
  });
};

export const close = () => picked(undefined);
export const togglePause = () => paused(!paused());

effect(() => {
  const product = picked();
  if (!product || paused()) return;
  let live = true;
  const stop = watchStock(product.id, (figure) => {
    if (!live) return;
    batch(() => {
      stock(figure);
      updates(updates() + 1);
    });
  });
  onCleanup(() => {
    live = false;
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
