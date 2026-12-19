import { batch, computed, effect, onCleanup, signal } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

export const products = computed(async () => fetchProducts());

export const pickedId = signal<number | null>(null);
export const pickedTitle = signal('');
export const paused = signal(false);
export const stock = signal<number | null>(null);
export const updates = signal(0);

export const pick = (id: number, title: string) => {
  if (pickedId() === id) return;
  batch(() => {
    pickedId(id);
    pickedTitle(title);
    paused(false);
    stock(null);
    updates(0);
  });
};

export const close = () =>
  batch(() => {
    pickedId(null);
    paused(false);
    stock(null);
    updates(0);
  });

export const togglePause = () => paused(!paused());

effect(() => {
  const id = pickedId();
  if (id === null || paused()) return;
  let open = true;
  const stop = watchStock(id, (value) => {
    if (!open) return;
    batch(() => {
      stock(value);
      updates(updates() + 1);
    });
  });
  onCleanup(() => {
    open = false;
    stop();
  });
});
