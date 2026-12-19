import { computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

type Product = { id: number; title: string };

const products = computed(async () => fetchProducts());
const picked = signal<Product | undefined>(undefined);
const paused = signal(false);
const stock = signal<number | undefined>(undefined);
const updates = signal(0);

const pick = (product: Product) => {
  if (picked()?.id === product.id) return;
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

effect(() => {
  const product = picked();
  if (!product || paused()) return;
  let open = true;
  const stop = watchStock(product.id, (value) => {
    if (!open) return;
    stock(value);
    updates(updates() + 1);
  });
  onCleanup(() => {
    open = false;
    stop();
  });
});

const stockText = () => {
  const value = stock();
  return value === undefined ? 'stock: …' : value === 0 ? 'stock: sold out' : `stock: ${value}`;
};
const updatesText = () => (updates() === 1 ? '1 update' : `${updates()} updates`);
const low = () => {
  const value = stock();
  return value !== undefined && value >= 1 && value <= 3;
};

export const App = defineComponent(() => html`
  <div data-testid="products">
    ${when(
      products.loading(),
      html`<p>loading products</p>`,
      when(products, (list) => html`
        <ul>
          ${repeat(list(), (p) => html`<li data-testid="product" @click=${pick(p)}>${p.title}</li>`, { key: 'id' })}
        </ul>
      `, {
        failed: html`<p>products error: ${products.error()?.message}</p><button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
      }),
    )}
  </div>
  <div data-testid="panel">
    ${when(picked(), (product) => html`
      <p>watching ${product.title}</p>
      <p data-testid="stock">${stockText()}</p>
      <p data-testid="updates">${updatesText()}</p>
      ${when(low(), html`<span data-testid="badge">low stock</span>`)}
      <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
      <button data-testid="close" @click=${close}>close</button>
    `, html`<p>pick a product</p>`)}
  </div>
`);
