import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());
  const list = computed(() => products() ?? []);

  const selected = signal<Product | null>(null);
  const paused = signal(false);
  const latest = signal<number | null>(null);
  const updates = signal(0);

  const stock = computed(() => {
    const figure = latest();
    if (figure === null) return '…';
    return figure === 0 ? 'sold out' : `${figure}`;
  });
  const low = computed(() => {
    const figure = latest();
    return figure !== null && figure >= 1 && figure <= 3;
  });

  const receive = (figure: number) => {
    batch(() => {
      latest(figure);
      updates(updates() + 1);
    });
  };

  // The only place a feed is opened: it is closed before the next one opens, and when paused or closed
  effect(() => {
    const product = selected();
    if (!product || paused()) return;
    onCleanup(watchStock(product.id, receive));
  });

  const show = (product: Product | null) => {
    if (selected()?.id === product?.id) return;
    batch(() => {
      latest(null);
      updates(0);
      paused(false);
      selected(product);
    });
  };

  return {
    template: html`
      <div data-testid="products">
        ${when(
          products.loading(),
          html`<p>loading products</p>`,
          when(
            products,
            html`
              <ul>
                ${repeat(
                  list(),
                  (product) => html`
                    <li><button data-testid="product" @click=${show(product)}>${product.title}</button></li>
                  `,
                  { key: 'id' },
                )}
              </ul>
            `,
            {
              failed: html`
                <div>
                  <p>products error: ${products.error()?.message}</p>
                  <button data-testid="retry-products" @click=${products.reload()}>retry</button>
                </div>
              `,
            },
          ),
        )}
      </div>
      <div data-testid="panel">
        ${when(
          selected() !== null,
          html`
            <section>
              <h2>watching ${selected()?.title}</h2>
              <p data-testid="stock">stock: ${stock()}</p>
              <p data-testid="updates">${updates()} ${updates() === 1 ? 'update' : 'updates'}</p>
              ${when(low(), html`<strong data-testid="badge">low stock</strong>`)}
              <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
              <button data-testid="close" @click=${show(null)}>close</button>
            </section>
          `,
          html`<p>pick a product</p>`,
        )}
      </div>
    `,
  };
});
