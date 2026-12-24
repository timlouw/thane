import { batch, computed, css, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());

  const picked = signal<Product | null>(null);
  const paused = signal(false);
  const figure = signal<number | null>(null);
  const updates = signal(0);

  const stock = computed(() => {
    const latest = figure();
    if (latest === null) return '…';
    return latest === 0 ? 'sold out' : `${latest}`;
  });
  const low = computed(() => {
    const latest = figure();
    return latest !== null && latest >= 1 && latest <= 3;
  });

  const choose = (product: Product) => {
    if (picked()?.id === product.id) return;
    batch(() => {
      picked(product);
      paused(false);
      figure(null);
      updates(0);
    });
  };

  // The one feed: that of the picked product, unless paused. The cleanup closes it before the next opens
  effect(() => {
    const product = picked();
    if (!product || paused()) return;
    const close = watchStock(product.id, (latest) => {
      batch(() => {
        figure(latest);
        updates(untrack(() => updates()) + 1);
      });
    });
    onCleanup(() => close());
  });

  return {
    template: html`
      <section data-testid="products">
        ${when(
          products.loading(),
          html`<p>loading products</p>`,
          when(
            products,
            (list) => html`
              <ul>
                ${repeat(
                  list,
                  (product) => html`
                    <li><button data-testid="product" @click=${choose(product)}>${product.title}</button></li>
                  `,
                  { key: 'id' },
                )}
              </ul>
            `,
            {
              failed: html`
                <div>
                  <p>products error: ${products.error()?.message}</p>
                  <button data-testid="retry-products" @click=${products.reload()}>Retry</button>
                </div>
              `,
            },
          ),
        )}
      </section>
      <section data-testid="panel">
        ${when(
          picked(),
          (product) => html`
            <div>
              <h2>watching ${product.title}</h2>
              <p data-testid="stock">stock: ${stock()}</p>
              <p data-testid="updates">${updates()} ${updates() === 1 ? 'update' : 'updates'}</p>
              ${when(low(), html`<p data-testid="badge">low stock</p>`)}
              <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
              <button data-testid="close" @click=${picked(null)}>close</button>
            </div>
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
