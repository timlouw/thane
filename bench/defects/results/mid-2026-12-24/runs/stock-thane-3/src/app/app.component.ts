import { batch, computed, css, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());

  const picked = signal<Product | undefined>(undefined);
  const paused = signal(false);
  const figure = signal<number | undefined>(undefined);
  const updates = signal(0);

  // figure and updates belong to the picked product: all four change together
  const show = (product: Product | undefined) =>
    batch(() => {
      picked(product);
      paused(false);
      figure(undefined);
      updates(0);
    });
  const pick = (product: Product) => {
    if (picked()?.id !== product.id) show(product);
  };

  const receive = (id: number, stock: number) => {
    if (untrack(() => picked()?.id) !== id) return;
    batch(() => {
      figure(stock);
      updates(untrack(() => updates()) + 1);
    });
  };

  // The one feed: closed by the cleanup before another opens, and when the panel closes or pauses
  effect(() => {
    const id = picked()?.id;
    if (id === undefined || paused()) return;
    onCleanup(watchStock(id, (stock) => receive(id, stock)));
  });

  const stockText = computed(() => (figure() === 0 ? 'sold out' : (figure() ?? '…')));
  const low = computed(() => {
    const stock = figure();
    return stock !== undefined && stock >= 1 && stock <= 3;
  });

  return {
    template: html`
      <section data-testid="products">
        ${when(
          products.loading(),
          html`<p>loading products</p>`,
          when(
            products,
            html`
              <ul>
                ${repeat(
                  products() ?? [],
                  (product) => html`
                    <li><button type="button" data-testid="product" @click=${pick(product)}>${product.title}</button></li>
                  `,
                  { key: 'id' },
                )}
              </ul>
            `,
            {
              failed: html`
                <p>products error: ${products.error()?.message}</p>
                <button type="button" data-testid="retry-products" @click=${products.reload()}>Retry</button>
              `,
            },
          ),
        )}
      </section>
      <section data-testid="panel">
        ${when(
          picked(),
          html`
            <h2>watching ${picked()?.title}</h2>
            <p data-testid="stock">stock: ${stockText()}</p>
            <p data-testid="updates">${updates()} ${updates() === 1 ? 'update' : 'updates'}</p>
            ${when(low(), html`<p data-testid="badge">low stock</p>`)}
            <button type="button" data-testid="pause" @click=${paused(!paused())}>
              ${paused() ? 'resume' : 'pause'}
            </button>
            <button type="button" data-testid="close" @click=${show(undefined)}>close</button>
          `,
          html`<p>pick a product</p>`,
        )}
      </section>
    `,
    styles: css`
      :host {
        display: flex;
        gap: 2rem;
      }
    `,
  };
});
