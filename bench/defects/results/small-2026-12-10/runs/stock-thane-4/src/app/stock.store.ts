import { batch, computed, effect, onCleanup, signal } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

export type Product = { id: number; title: string };
type Reading = { productId: number; stock: number; updates: number };

// The product list: loads when the page does; products.reload() asks again
export const products = computed(async () => fetchProducts());
export const productsError = computed(() => (products.error() as Error | undefined)?.message ?? '');

// The picked product, by id; undefined while the panel is closed
const pickedId = signal<number | undefined>(undefined);
export const paused = signal(false);
// The latest figure and the figures received since the pick, with the product they belong to
const reading = signal<Reading | undefined>(undefined);

export const pickedProduct = computed(() => products()?.find((product) => product.id === pickedId()));
// The reading, only while it is for the picked product
const current = computed(() => {
  const latest = reading();
  return latest !== undefined && latest.productId === pickedId() ? latest : undefined;
});

// One feed: open for the picked product unless paused; closed when the product changes, is closed, or pauses
effect(() => {
  const isPaused = paused();
  const id = pickedId();
  if (id !== undefined && !isPaused) {
    const close = watchStock(id, (stock) => {
      const previous = reading();
      const updates = previous !== undefined && previous.productId === id ? previous.updates + 1 : 1;
      reading({ productId: id, stock, updates });
    });
    onCleanup(close);
  }
});

export const pick = (id: number) =>
  batch(() => {
    if (pickedId() === id) return;
    reading(undefined);
    paused(false);
    pickedId(id);
  });

export const close = () =>
  batch(() => {
    reading(undefined);
    paused(false);
    pickedId(undefined);
  });

export const togglePause = () => paused(!paused());

export const stockText = () => {
  const latest = current();
  if (latest === undefined) return 'stock: …';
  return latest.stock === 0 ? 'stock: sold out' : `stock: ${latest.stock}`;
};

export const updatesText = () => {
  const count = current()?.updates ?? 0;
  return count === 1 ? '1 update' : `${count} updates`;
};

export const low = computed(() => {
  const latest = current();
  return latest !== undefined && latest.stock >= 1 && latest.stock <= 3;
});
