import { computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';
import type { Product } from '../api.js';

const products = computed(async () => fetchProducts());
const picked = signal<Product | undefined>(undefined);
const paused = signal(false);
const stock = signal<number | undefined>(undefined);
const updates = signal(0);

const pick = (product: Product) => {
  if (untrack(picked)?.id === product.id) return;
  stock(undefined);
  updates(0);
  paused(false);
  picked(product);
};
const close = () => {
  picked(undefined);
  paused(false);
  stock(undefined);
  updates(0);
};
const togglePause = () => paused(!paused());

const stockText = () => {
  const n = stock();
  return n === undefined ? '…' : n === 0 ? 'sold out' : String(n);
};
const updatesText = () => (updates() === 1 ? '1 update' : `${updates()} updates`);
const low = () => {
  const n = stock();
  return n !== undefined && n >= 1 && n <= 3;
};

export const App = defineComponent(() => {
  effect(() => {
    const product = picked();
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

  return html`
    <div data-testid="products">
      ${when(products, (list) => html`
        <div>
          ${repeat(list(), (p) => html`<div data-testid="product" @click=${pick(p)}>${p.title}</div>`, { key: 'id' })}
        </div>
      `, {
        loading: html`<p>loading products</p>`,
        failed: html`<p>products error: ${(products.error() as Error).message}</p><button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
      })}
    </div>
    <div data-testid="panel">
      ${when(picked(), (p) => html`
        <div>
          <p>watching ${p.title}</p>
          <p data-testid="stock">stock: ${stockText()}</p>
          <p data-testid="updates">${updatesText()}</p>
          ${when(low(), html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${close}>close</button>
        </div>
      `, html`<p>pick a product</p>`)}
    </div>
  `;
});
