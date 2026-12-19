import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

const products = computed(async () => fetchProducts());
const picked = signal<Product | null>(null);
const paused = signal(false);
const stock = signal<number | null>(null);
const updates = signal(0);

const pick = (product: Product) => {
  if (picked()?.id === product.id) return;
  batch(() => {
    picked(product);
    paused(false);
    stock(null);
    updates(0);
  });
};
const close = () => {
  batch(() => {
    picked(null);
    paused(false);
    stock(null);
    updates(0);
  });
};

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

const stockText = () => (stock() === null ? 'stock: …' : stock() === 0 ? 'stock: sold out' : `stock: ${stock()}`);
const updatesText = () => (updates() === 1 ? '1 update' : `${updates()} updates`);
const low = () => {
  const n = stock();
  return n !== null && n >= 1 && n <= 3;
};

export const App = defineComponent(() => ({
  template: html`
    <div data-testid="products">
      ${when(products, (list) => html`
        <ul>
          ${repeat(list, (product) => html`<li data-testid="product" @click=${pick(product)}>${product.title}</li>`, { key: 'id' })}
        </ul>
      `, {
        loading: html`<p>loading products</p>`,
        failed: html`<p>products error: ${products.error()?.message}</p><button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
      })}
    </div>
    <div data-testid="panel">
      ${when(picked(), (product) => html`
        <p>watching ${product.title}</p>
        <p data-testid="stock">${stockText()}</p>
        <p data-testid="updates">${updatesText()}</p>
        ${when(low(), html`<span data-testid="badge">low stock</span>`)}
        <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
        <button data-testid="close" @click=${close}>close</button>
      `, html`<p>pick a product</p>`)}
    </div>
  `,
}));
