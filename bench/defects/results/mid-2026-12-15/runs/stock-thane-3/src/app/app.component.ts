import { computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());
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

  effect(() => {
    const product = picked();
    if (!product || paused()) return;
    let live = true;
    const stop = watchStock(product.id, (figure) => {
      if (!live) return;
      stock(figure);
      updates(updates() + 1);
    });
    onCleanup(() => {
      live = false;
      stop();
    });
  });

  const stockText = () => (stock() === undefined ? 'stock: …' : stock() === 0 ? 'stock: sold out' : `stock: ${stock()}`);
  const updatesText = () => (updates() === 1 ? '1 update' : `${updates()} updates`);
  const low = () => {
    const n = stock();
    return n !== undefined && n >= 1 && n <= 3;
  };

  return html`
    <div data-testid="products">
      ${when(
        products,
        (list) => html`<ul>
          ${repeat(list(), (p) => html`<li data-testid="product" @click=${pick(p)}>${p.title}</li>`, { key: 'id' })}
        </ul>`,
        {
          loading: html`<p>loading products</p>`,
          failed: html`<p>products error: ${(products.error() as Error).message}</p>
            <button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
        },
      )}
    </div>
    <div data-testid="panel">
      ${when(
        picked(),
        (product) => html`<p>watching ${product.title}</p>
          <p data-testid="stock">${stockText()}</p>
          <p data-testid="updates">${updatesText()}</p>
          ${when(low(), html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${close}>close</button>`,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
