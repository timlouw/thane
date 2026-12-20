import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

type Product = { id: number; title: string };

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());
  const picked = signal<Product | undefined>(undefined);
  const paused = signal(false);
  const stock = signal<number | undefined>(undefined);
  const updates = signal(0);

  const pick = (product: Product) => {
    if (picked()?.id === product.id) return;
    batch(() => {
      stock(undefined);
      updates(0);
      paused(false);
      picked(product);
    });
  };
  const close = () => {
    batch(() => {
      picked(undefined);
      paused(false);
      stock(undefined);
      updates(0);
    });
  };

  effect(() => {
    const product = picked();
    if (!product || paused()) return;
    let open = true;
    const stop = watchStock(product.id, (n) => {
      if (!open) return;
      stock(n);
      updates(updates() + 1);
    });
    onCleanup(() => {
      open = false;
      stop();
    });
  });

  const stockText = computed(() => {
    const n = stock();
    return n === undefined ? 'stock: …' : n === 0 ? 'stock: sold out' : `stock: ${n}`;
  });
  const updatesText = computed(() => (updates() === 1 ? '1 update' : `${updates()} updates`));
  const low = computed(() => {
    const n = stock();
    return n !== undefined && n >= 1 && n <= 3;
  });

  return html`
    <div data-testid="products">
      ${when(
        products.loading(),
        html`<p>loading products</p>`,
        when(
          products,
          html`
            ${repeat(
              products() ?? [],
              (product) => html`<div data-testid="product" @click=${pick(product)}>${product.title}</div>`,
              { key: 'id' },
            )}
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
          <p>watching ${product.title}</p>
          <p data-testid="stock">${stockText()}</p>
          <p data-testid="updates">${updatesText()}</p>
          ${when(low(), html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${close}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
