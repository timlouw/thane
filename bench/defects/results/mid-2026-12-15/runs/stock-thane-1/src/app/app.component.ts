import { computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

const products = computed(async () => await fetchProducts());
const picked = signal<Product | null>(null);
const paused = signal(false);
const stock = signal<number | null>(null);
const updates = signal(0);

effect(() => {
  picked();
  untrack(() => {
    paused(false);
    stock(null);
    updates(0);
  });
});

effect(() => {
  const product = picked();
  if (product === null || paused()) return;
  let live = true;
  const close = watchStock(product.id, (figure) => {
    if (!live) return;
    stock(figure);
    updates(updates() + 1);
  });
  onCleanup(() => {
    live = false;
    close();
  });
});

const stockText = () => {
  const n = stock();
  return n === null ? '…' : n === 0 ? 'sold out' : String(n);
};
const updatesText = () => (updates() === 1 ? '1 update' : `${updates()} updates`);
const low = () => {
  const n = stock();
  return n !== null && n >= 1 && n <= 3;
};
const errorText = () => {
  const e = products.error() as unknown;
  return e instanceof Error ? e.message : String(e);
};

export const App = defineComponent(
  () => html`
    <div data-testid="products">
      ${when(products, (list) => html`${repeat(list(), (p) => html`<div data-testid="product" @click=${picked(p)}>${p.title}</div>`, { key: 'id' })}`, {
        loading: html`<p>loading products</p>`,
        failed: html`<p>products error: ${errorText()}</p><button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
      })}
    </div>
    <div data-testid="panel">
      ${when(
        picked(),
        (p) => html`
          <p>watching ${p.title}</p>
          <p data-testid="stock">stock: ${stockText()}</p>
          <p data-testid="updates">${updatesText()}</p>
          ${when(low(), html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${picked(null)}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `,
);
