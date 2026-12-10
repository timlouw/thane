import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';
import type { Product } from '../api.js';

export const App = defineComponent(() => {
  // The product list, loaded when the page loads; reload() asks again
  const products = computed(async () => await fetchProducts());
  const productsError = () => {
    const error = products.error();
    return error instanceof Error ? error.message : String(error);
  };

  // The panel's state
  const picked = signal<Product | null>(null);
  const paused = signal(false);
  const stock = signal<number | undefined>(undefined);
  const updates = signal(0);

  const pickedId = computed(() => picked()?.id);
  const title = computed(() => picked()?.title ?? '');
  const open = computed(() => picked() !== null);
  const stockText = computed(() => {
    const value = stock();
    if (value === undefined) return 'stock: …';
    return value === 0 ? 'stock: sold out' : `stock: ${value}`;
  });
  const updatesText = computed(() => (updates() === 1 ? '1 update' : `${updates()} updates`));
  const low = computed(() => {
    const value = stock();
    return value !== undefined && value >= 1 && value <= 3;
  });

  const pick = (product: Product) => {
    if (untrack(() => pickedId()) === product.id) return;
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
      stock(undefined);
      updates(0);
    });
  const togglePause = () => paused(!paused());

  // One feed: the picked product's, while the panel is open and not paused
  effect(() => {
    const id = pickedId();
    if (id === undefined || paused()) return;
    let live = true;
    const stop = watchStock(id, (figure) => {
      if (!live || untrack(() => pickedId()) !== id) return;
      batch(() => {
        stock(figure);
        updates(untrack(() => updates()) + 1);
      });
    });
    onCleanup(() => {
      live = false;
      stop();
    });
  });

  return html`
    <section data-testid="products">
      ${when(
        products,
        (loaded) => html`
          <ul>
            ${repeat(
              loaded(),
              (product) => html`<li data-testid="product" @click=${pick(product)}>${product.title}</li>`,
              { key: 'id' },
            )}
          </ul>
        `,
        {
          loading: html`<p>loading products</p>`,
          failed: html`
            <div>
              <p>products error: ${productsError()}</p>
              <button data-testid="retry-products" @click=${products.reload()}>retry</button>
            </div>
          `,
        },
      )}
    </section>
    <section data-testid="panel">
      ${when(
        open(),
        html`
          <div>
            <h2>watching ${title()}</h2>
            <p data-testid="stock">${stockText()}</p>
            <p data-testid="updates">${updatesText()}</p>
            ${when(low(), html`<span data-testid="badge">low stock</span>`)}
            <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
            <button data-testid="close" @click=${close}>close</button>
          </div>
        `,
        html`<p>pick a product</p>`,
      )}
    </section>
  `;
});
