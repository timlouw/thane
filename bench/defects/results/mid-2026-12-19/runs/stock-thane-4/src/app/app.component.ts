import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

const products = computed(async () => fetchProducts());
const selected = signal<Product | undefined>(undefined);
const paused = signal(false);
const stock = signal<number | undefined>(undefined);
const updates = signal(0);

const pick = (product: Product) => {
  if (selected()?.id === product.id) return;
  batch(() => {
    selected(product);
    paused(false);
    stock(undefined);
    updates(0);
  });
};
const close = () => selected(undefined);

effect(() => {
  const product = selected();
  if (!product || paused()) return;
  const stop = watchStock(product.id, (figure) => {
    if (selected()?.id !== product.id) return;
    batch(() => {
      stock(figure);
      updates(updates() + 1);
    });
  });
  onCleanup(stop);
});

export const App = defineComponent(() => {
  return html`
    <div data-testid="products">
      ${when(
        products.loading(),
        html`<p>loading products</p>`,
        when(
          products,
          (list) => html`${repeat(list(), (p) => html`<div data-testid="product" @click=${pick(p)}>${p.title}</div>`, { key: 'id' })}`,
          { failed: html`<p>products error: ${products.error()?.message}</p><button data-testid="retry-products" @click=${products.reload()}>retry</button>` },
        ),
      )}
    </div>
    <div data-testid="panel">
      ${when(
        selected(),
        (p) => html`
          <p>watching ${p.title}</p>
          <p data-testid="stock">stock: ${stock() === undefined ? '…' : stock() === 0 ? 'sold out' : stock()}</p>
          <p data-testid="updates">${updates()} ${updates() === 1 ? 'update' : 'updates'}</p>
          ${when(stock() !== undefined && stock()! >= 1 && stock()! <= 3, html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${close}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
