import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());

  const picked = signal<Product | null>(null);
  const paused = signal(false);
  const stock = signal<number | null>(null);
  const updates = signal(0);
  const low = computed(() => {
    const figure = stock();
    return figure !== null && figure >= 1 && figure <= 3;
  });

  // Picks a product, or none, and starts its panel afresh
  const pick = (product: Product | null) => {
    if (picked()?.id === product?.id) return;
    batch(() => {
      picked(product);
      paused(false);
      stock(null);
      updates(0);
    });
  };

  // The one feed: that of the picked product while not paused
  effect(() => {
    const product = picked();
    if (!product || paused()) return;
    let open = true;
    const stop = watchStock(product.id, (figure) => {
      if (!open) return;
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
                  <li><button data-testid="product" @click=${pick(product)}>${product.title}</button></li>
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
        (product) => html`
          <h2>watching ${product.title}</h2>
          <p data-testid="stock">stock: ${stock() === null ? '…' : stock() === 0 ? 'sold out' : stock()}</p>
          <p data-testid="updates">${updates()} ${updates() === 1 ? 'update' : 'updates'}</p>
          ${when(low(), html`<strong data-testid="badge">low stock</strong>`)}
          <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${pick(null)}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
