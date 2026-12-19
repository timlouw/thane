import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

type Product = { id: number; title: string };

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
const close = () =>
  batch(() => {
    picked(null);
    paused(false);
    stock(null);
    updates(0);
  });

effect(() => {
  const product = picked();
  if (product === null || paused()) return;
  let active = true;
  const stop = watchStock(product.id, (figure) => {
    if (!active) return;
    stock(figure);
    updates(updates() + 1);
  });
  onCleanup(() => {
    active = false;
    stop();
  });
});

const stockText = () => (stock() === null ? '…' : stock() === 0 ? 'sold out' : String(stock()));
const updatesText = () => `${updates()} ${updates() === 1 ? 'update' : 'updates'}`;
const low = () => {
  const n = stock();
  return n !== null && n >= 1 && n <= 3;
};

export const App = defineComponent(() => ({
  template: html`
    <div data-testid="products">
      ${when(
        products.loading(),
        html`<p>loading products</p>`,
        when(
          products,
          (list) => html`
            <ul>
              ${repeat(list, (p) => html`<li data-testid="product" @click=${pick(p)}>${p.title}</li>`, { key: 'id' })}
            </ul>
          `,
          {
            failed: html`<p>products error: ${products.error()?.message}</p>
              <button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
          },
        ),
      )}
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
          <button data-testid="close" @click=${close}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `,
}));
