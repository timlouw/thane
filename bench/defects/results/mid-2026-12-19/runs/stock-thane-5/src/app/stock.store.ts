import { batch, computed, effect, onCleanup, signal } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

export const products = computed(async () => fetchProducts());

const pickedId = signal<number | undefined>(undefined);
export const paused = signal(false);
const stock = signal<number | undefined>(undefined);
const count = signal(0);

export const selected = computed(() => products()?.find((p) => p.id === pickedId()));

export const pick = (id: number) => {
  if (untrackedPicked() === id) return;
  batch(() => {
    pickedId(id);
    paused(false);
    stock(undefined);
    count(0);
  });
};

function untrackedPicked() {
  return pickedId();
}

export const close = () =>
  batch(() => {
    pickedId(undefined);
    paused(false);
    stock(undefined);
    count(0);
  });

export const togglePause = () => paused(!paused());

export const stockText = () => {
  const s = stock();
  return s === undefined ? '…' : s === 0 ? 'sold out' : String(s);
};
export const updatesText = () => `${count()} ${count() === 1 ? 'update' : 'updates'}`;
export const low = computed(() => {
  const s = stock();
  return s !== undefined && s >= 1 && s <= 3;
});

effect(() => {
  const id = pickedId();
  if (id === undefined || paused()) return;
  let live = true;
  const stop = watchStock(id, (value) => {
    if (!live) return;
    batch(() => {
      stock(value);
      count(count() + 1);
    });
  });
  onCleanup(() => {
    live = false;
    stop();
  });
});
