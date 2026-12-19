import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => fetchProducts());
  const picked = signal<Product | null>(null);
  const paused = signal(false);
  const stock = signal<number | undefined>(undefined);
  const updates = signal(0);

  const pick = (product: Product) => {
    if (untrack(() => picked())?.id === product.id) return;
    batch(() => {
      stock(undefined);
      updates(0);
      paused(false);
      picked(product);
    });
  };
  const close = () =>
    batch(() => {
      picked(null);
      paused(false);
    });

  effect(() => {
    const product = picked();
    if (product === null || paused()) return;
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

  const low = computed(() => {
    const n = stock();
    return n !== undefined && n >= 1 && n <= 3;
  });
  const stockText = computed(() => {
    const n = stock();
    return n === undefined ? '…' : n === 0 ? 'sold out' : String(n);
  });

  return html`
    <div data-testid="products">
      ${when(products, (list) => html`<ul>${repeat(list, (p) => html`<li data-testid="product" @click=${pick(p)}>${p.title}</li>`, { key: 'id' })}</ul>`, {
        loading: html`<p>loading products</p>`,
        failed: html`<p>products error: ${products.error()?.message}</p><button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
      })}
    </div>
    <div data-testid="panel">
      ${when(
        picked(),
        (p) => html`
          <p>watching ${p.title}</p>
          <p data-testid="stock">stock: ${stockText()}</p>
          <p data-testid="updates">${updates() === 1 ? '1 update' : `${updates()} updates`}</p>
          ${when(low(), html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${close}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
