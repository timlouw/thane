import { computed, effect, onCleanup, signal } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

export type Product = { id: number; title: string };

export const products = computed(async () => fetchProducts());

const pickedSignal = signal<Product | null>(null);
export const picked = pickedSignal;
export const paused = signal(false);
export const stock = signal<number | null>(null);
export const updates = signal(0);

export const pick = (product: Product) => {
  if (pickedSignal()?.id === product.id) return;
  stock(null);
  updates(0);
  paused(false);
  pickedSignal(product);
};

export const close = () => {
  paused(false);
  pickedSignal(null);
  stock(null);
  updates(0);
};

export const togglePause = () => paused(!paused());

effect(() => {
  const product = pickedSignal();
  if (!product || paused()) return;
  let open = true;
  const stop = watchStock(product.id, (n) => {
    if (!open) return;
    stock(n);
    updates(updates() + 1);
  });
  onCleanup(() => {
    open = false;
    stop();
  });
});

export const low = computed(() => {
  const n = stock();
  return n !== null && n >= 1 && n <= 3;
});
