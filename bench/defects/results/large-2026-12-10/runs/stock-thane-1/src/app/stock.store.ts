import { batch, computed, effect, onCleanup, signal, untrack, type ReadonlySignal } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const products = computed(async () => fetchProducts());

export const productsError = () => {
  const error = products.error();
  return error instanceof Error ? error.message : String(error);
};

const picked = signal<Product | null>(null);
export const selected: ReadonlySignal<Product | null> = picked;
const pausedState = signal(false);
export const paused: ReadonlySignal<boolean> = pausedState;
const latest = signal<number | null>(null);
const received = signal(0);

export const title = computed(() => picked()?.title ?? '');
export const stockText = computed(() => {
  const n = latest();
  return n === null ? '…' : n === 0 ? 'sold out' : String(n);
});
export const updatesText = computed(() => `${received()} ${received() === 1 ? 'update' : 'updates'}`);
export const lowStock = computed(() => {
  const n = latest();
  return n !== null && n >= 1 && n <= 3;
});

export const pick = (product: Product) => {
  if (untrack(() => picked())?.id === product.id) return;
  batch(() => {
    picked(product);
    pausedState(false);
    latest(null);
    received(0);
  });
};

export const close = () =>
  batch(() => {
    picked(null);
    pausedState(false);
    latest(null);
    received(0);
  });

export const togglePause = () => pausedState(!untrack(() => pausedState()));

// The one open feed: the picked product's, while it is not paused
effect(() => {
  const product = picked();
  if (!product || pausedState()) return;
  let live = true;
  const stop = watchStock(product.id, (stock) => {
    if (!live) return;
    batch(() => {
      latest(stock);
      received(untrack(() => received()) + 1);
    });
  });
  onCleanup(() => {
    live = false;
    stop();
  });
});
