import { batch, computed, effect, onCleanup, signal } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

export const products = computed(async () => fetchProducts());

export const picked = signal<{ id: number; title: string } | undefined>(undefined);
export const paused = signal(false);
export const stock = signal<number | undefined>(undefined);
export const updates = signal(0);

export const pick = (product: { id: number; title: string }) => {
  if (picked()?.id === product.id) return;
  batch(() => {
    picked(product);
    paused(false);
    stock(undefined);
    updates(0);
  });
};
export const close = () =>
  batch(() => {
    picked(undefined);
    paused(false);
    stock(undefined);
    updates(0);
  });
export const togglePause = () => paused(!paused());

effect(() => {
  const product = picked();
  if (!product || paused()) return;
  let open = true;
  const stop = watchStock(product.id, (figure) => {
    if (!open) return;
    batch(() => {
      stock(figure);
      updates(updates() + 1);
    });
  });
  onCleanup(() => {
    open = false;
    stop();
  });
});
