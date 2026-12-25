import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());

  const selected = signal<Product | undefined>(undefined);
  const paused = signal(false);
  const stock = signal<number | undefined>(undefined);
  const updates = signal(0);

  const show = (product: Product | undefined) => {
    batch(() => {
      selected(product);
      paused(false);
      stock(undefined);
      updates(0);
    });
  };
  const pick = (product: Product) => {
    if (selected()?.id !== product.id) show(product);
  };

  // The only place a feed is opened: the cleanup closes it before the next one, and when the app is destroyed
  effect(() => {
    const product = selected();
    if (!product || paused()) return;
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

  const figure = computed(() => {
    const latest = stock();
    if (latest === undefined) return '…';
    return latest === 0 ? 'sold out' : String(latest);
  });
  const low = computed(() => {
    const latest = stock();
    return latest !== undefined && latest >= 1 && latest <= 3;
  });

  return html`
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
                  <li>
                    <button type="button" data-testid="product" @click=${pick(product)}>${product.title}</button>
                  </li>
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
        selected(),
        html`
          <h2>watching ${selected()?.title}</h2>
          <p data-testid="stock">stock: ${figure()}</p>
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
  `;
});
