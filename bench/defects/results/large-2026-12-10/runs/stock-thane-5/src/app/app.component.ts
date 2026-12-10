import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());
  const productsError = computed(() => {
    const failure: unknown = products.error();
    return failure instanceof Error ? failure.message : String(failure ?? '');
  });

  // The product the panel shows, or null when no product is picked
  const picked = signal<Product | null>(null);
  const paused = signal(false);
  // The latest figure for the picked product, or null before its first one
  const stock = signal<number | null>(null);
  const updates = signal(0);

  const low = computed(() => {
    const latest = stock();
    return latest !== null && latest >= 1 && latest <= 3;
  });
  const stockText = computed(() => {
    const latest = stock();
    if (latest === null) return '…';
    return latest === 0 ? 'sold out' : String(latest);
  });
  const updatesText = computed(() => `${updates()} ${updates() === 1 ? 'update' : 'updates'}`);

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

  const togglePause = () => paused(!paused());

  // One feed: the picked product's, while the panel shows it and is not paused
  effect(() => {
    const product = picked();
    if (product === null || paused()) return;
    let open = true;
    const stop = watchStock(product.id, (figure) => {
      // A figure is only ever shown for the product it belongs to
      if (!open || untrack(() => picked()?.id) !== product.id) return;
      batch(() => {
        stock(figure);
        updates(untrack(() => updates()) + 1);
      });
    });
    onCleanup(() => {
      open = false;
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
              (product) => html`<li data-testid="product" class:picked=${picked()?.id === product.id} @click=${pick(product)}>${product.title}</li>`,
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
        picked(),
        (product) => html`
          <div>
            <h2>watching ${product.title}</h2>
            <p data-testid="stock">stock: ${stockText()}</p>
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
