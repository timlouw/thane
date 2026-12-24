import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());

  const picked = signal<Product | null>(null);
  const paused = signal(false);
  // what the feeds of the picked product have sent since it was picked
  const figure = signal<number | null>(null);
  const updates = signal(0);

  const stockText = computed(() => {
    const stock = figure();
    if (stock === null) return '…';
    return stock === 0 ? 'sold out' : String(stock);
  });
  const low = computed(() => {
    const stock = figure();
    return stock !== null && stock >= 1 && stock <= 3;
  });

  const show = (product: Product | null) => {
    if (picked()?.id === product?.id) return;
    batch(() => {
      picked(product);
      paused(false);
      figure(null);
      updates(0);
    });
  };

  // the one feed: open while a product is picked and not paused
  effect(() => {
    const product = picked();
    if (!product || paused()) return;
    let open = true;
    const close = watchStock(product.id, (stock) => {
      if (!open) return;
      batch(() => {
        figure(stock);
        updates(updates() + 1);
      });
    });
    onCleanup(() => {
      open = false;
      close();
    });
  });

  return html`
    <div data-testid="products">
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
                  <li data-testid="product" @click=${show(product)}><button type="button">${product.title}</button></li>
                `,
                { key: 'id' },
              )}
            </ul>
          `,
          {
            failed: html`
              <p>products error: ${products.error()?.message}</p>
              <button data-testid="retry-products" @click=${products.reload()}>retry</button>
            `,
          },
        ),
      )}
    </div>
    <div data-testid="panel">
      ${when(
        picked(),
        html`
          <section>
            <h2>watching ${picked()?.title}</h2>
            <p data-testid="stock">stock: ${stockText()}</p>
            <p data-testid="updates">${updates()} ${updates() === 1 ? 'update' : 'updates'}</p>
            ${when(low(), html`<p data-testid="badge">low stock</p>`)}
            <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
            <button data-testid="close" @click=${show(null)}>close</button>
          </section>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
