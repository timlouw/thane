import { computed, effect, signal } from 'thane';
import type { Signal } from 'thane';
import type { AppStateProduct } from '../models/app-state.models.js';
import { getAllProducts } from '../utils/endpoints.js';

const STORAGE_KEY = 'appState';

interface PersistedState {
  products: AppStateProduct[];
}

const loadState = (): AppStateProduct[] => {
  try {
    const localState = localStorage.getItem(STORAGE_KEY);
    if (!localState) return [];

    const parsed = JSON.parse(localState) as Partial<PersistedState>;
    return Array.isArray(parsed.products) ? parsed.products : [];
  } catch {
    return [];
  }
};

const saved = loadState();

// The catalogue, as a signal for each product: what was saved, with the cart as it was left, or what the API
// gives when nothing was saved. It loads when something first reads it, and a page shows its loading() and its
// error(). The signals are made here, once for a load: a card follows its own product, and the cart writes it.
// `abort` is the run's AbortSignal, which cancels the request with the run
export const catalogue = computed(async (abort) => {
  const loaded: AppStateProduct[] =
    saved.length > 0 ? saved : (await getAllProducts(abort)).map((product) => ({ ...product, cartCount: 0 }));
  return loaded.map((product) => signal(product));
});

const NONE: Signal<AppStateProduct>[] = [];

// The products there are: none until the catalogue has loaded
export const products = computed(() => catalogue() ?? NONE);

export const cartCount = computed(() => products().reduce((sum, p) => sum + p().cartCount, 0));

// Saves the catalogue with its cart whenever a product changes. Nothing is saved while there is none
effect(() => {
  const all = products().map((p) => p());
  if (all.length === 0) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ products: all } satisfies PersistedState));
  } catch {
    return;
  }
});

export const addToCart = (productId: number) => {
  const product = products().find((p) => p().id === productId);
  if (product) product({ ...product(), cartCount: product().cartCount + 1 });
};

export const removeFromCart = (productId: number) => {
  const product = products().find((p) => p().id === productId);
  if (product && product().cartCount > 0) product({ ...product(), cartCount: product().cartCount - 1 });
};
