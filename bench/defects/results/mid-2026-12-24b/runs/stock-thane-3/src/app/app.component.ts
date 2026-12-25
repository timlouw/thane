import { batch, computed, css, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());

  const picked = signal<Product | null>(null);
  const paused = signal(false);
  const figure = signal<number | null>(null);
  const updates = signal(0);

  const show = (product: Product | null) => {
    batch(() => {
      picked(product);
      paused(false);
      figure(null);
      updates(0);
    });
  };
  const pick = (product: Product) => {
    if (picked()?.id !== product.id) show(product);
  };

  // The one feed: open while a product is picked and not paused
  effect(() => {
    const product = picked();
    if (!product || paused()) return;
    let open = true;
    const stop = watchStock(product.id, (stock) => {
      if (!open) return;
      batch(() => {
        figure(stock);
        updates(updates() + 1);
      });
    });
    onCleanup(() => {
      open = false;
      stop();
    });
  });

  const stockText = computed(() => {
    const stock = figure();
    if (stock === null) return '…';
    return stock === 0 ? 'sold out' : String(stock);
  });
  const low = computed(() => {
    const stock = figure();
    return stock !== null && stock >= 1 && stock <= 3;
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
                <button type="button" data-testid="retry-products" @click=${products.reload()}>retry</button>
              `,
            },
          ),
        )}
      </section>
      <section data-testid="panel">
        ${when(
          picked(),
          (product) => html`
            <h2>watching ${product.title}</h2>
            <p data-testid="stock">stock: ${stockText()}</p>
            <p data-testid="updates">${updates()} ${updates() === 1 ? 'update' : 'updates'}</p>
            ${when(low(), html`<strong data-testid="badge">low stock</strong>`)}
            <button type="button" data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
            <button type="button" data-testid="close" @click=${show(null)}>close</button>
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
