import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const App = defineComponent(() => {
  // The product list: loading until it answers; reload() asks again
  const products = computed(async () => fetchProducts());

  // The product the panel shows (null: none picked), whether its feed is paused, and what the feed has sent
  const selected = signal<Product | null>(null);
  const paused = signal(false);
  const stock = signal<number | null>(null);
  const updates = signal(0);

  const stockText = computed(() => {
    const latest = stock();
    if (latest === null) return 'stock: …';
    if (latest === 0) return 'stock: sold out';
    return `stock: ${latest}`;
  });
  const updateText = computed(() => (updates() === 1 ? '1 update' : `${updates()} updates`));
  const low = computed(() => {
    const latest = stock();
    return latest !== null && latest >= 1 && latest <= 3;
  });

  // Picking the product already shown changes nothing; another product starts from no figures and a running feed
  const pick = (product: Product) => {
    if (selected()?.id === product.id) return;
    batch(() => {
      selected(product);
      paused(false);
      stock(null);
      updates(0);
    });
  };
  const close = () =>
    batch(() => {
      selected(null);
      paused(false);
      stock(null);
      updates(0);
    });
  const togglePause = () => paused(!paused());

  // The one feed: open for the shown product unless the panel is closed or paused; each run closes the last
  effect(() => {
    const product = selected();
    if (product === null || paused()) return;
    let live = true;
    const stopFeed = watchStock(product.id, (figure) => {
      if (!live) return;
      batch(() => {
        stock(figure);
        updates(untrack(() => updates()) + 1);
      });
    });
    onCleanup(() => {
      live = false;
      stopFeed();
    });
  });

  return {
    template: html`
      <main>
        <section>
          <h2>Products</h2>
          <div data-testid="products">
            ${when(products, (loaded) => html`<ul>${repeat(loaded(), (product) => html`<li data-testid="product" @click=${pick(product)}>${product.title}</li>`, { key: 'id' })}</ul>`, {
              loading: html`<p>loading products</p>`,
              failed: html`<p>products error: ${(products.error() as Error).message}</p>
                <button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
            })}
          </div>
        </section>
        <section data-testid="panel">
          ${when(
            selected(),
            (product) => html`
              <h2>watching ${product.title}</h2>
              <p data-testid="stock">${stockText()}</p>
              <p data-testid="updates">${updateText()}</p>
              ${when(low(), html`<b data-testid="badge">low stock</b>`)}
              <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
              <button data-testid="close" @click=${close}>close</button>
            `,
            html`<p>pick a product</p>`,
          )}
        </section>
      </main>
    `,
  };
});
