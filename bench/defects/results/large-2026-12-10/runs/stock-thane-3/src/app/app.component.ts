import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';
import type { Product } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => fetchProducts());
  const productsError = () => {
    const error = products.error();
    return error instanceof Error ? error.message : String(error);
  };

  const picked = signal<Product | null>(null);
  const pickedId = computed(() => picked()?.id ?? null);
  const title = computed(() => picked()?.title ?? '');
  const stock = signal<number | null>(null);
  const updates = signal(0);
  const paused = signal(false);

  const pick = (product: Product) => {
    if (untrack(() => pickedId()) === product.id) return;
    batch(() => {
      stock(null);
      updates(0);
      paused(false);
      picked(product);
    });
  };
  const close = () =>
    batch(() => {
      picked(null);
      stock(null);
      updates(0);
      paused(false);
    });
  const togglePause = () => paused(!paused());

  // One feed at most: the feed of the picked product, while it is not paused
  effect(() => {
    const id = pickedId();
    if (id === null || paused()) return;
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

  const stockText = () => {
    const value = stock();
    if (value === null) return 'stock: …';
    if (value === 0) return 'stock: sold out';
    return `stock: ${value}`;
  };
  const updatesText = () => `${updates()} ${updates() === 1 ? 'update' : 'updates'}`;
  const lowStock = () => {
    const value = stock();
    return value !== null && value >= 1 && value <= 3;
  };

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
            <p>products error: ${productsError()}</p>
            <button data-testid="retry-products" @click=${products.reload()}>retry</button>
          `,
        },
      )}
    </section>
    <section data-testid="panel">
      ${when(
        pickedId() !== null,
        html`
          <h2>watching ${title()}</h2>
          <p data-testid="stock">${stockText()}</p>
          <p data-testid="updates">${updatesText()}</p>
          ${when(lowStock(), html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${close}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </section>
  `;
});
