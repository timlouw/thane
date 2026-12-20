import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

type Product = { id: number; title: string };

const products = computed(async () => await fetchProducts());

export const App = defineComponent(() => {
  const picked = signal<Product | undefined>(undefined);
  const paused = signal(false);
  const stock = signal<number | undefined>(undefined);
  const updates = signal(0);

  effect(() => {
    const product = picked();
    if (!product || paused()) return;
    let open = true;
    const close = watchStock(product.id, (figure) => {
      if (!open) return;
      batch(() => {
        stock(figure);
        updates(updates() + 1);
      });
    });
    onCleanup(() => {
      open = false;
      close();
    });
  });

  const pick = (product: Product) => {
    if (picked()?.id === product.id) return;
    batch(() => {
      picked(product);
      paused(false);
      stock(undefined);
      updates(0);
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
  const togglePause = () => paused(!paused());

  const stockText = computed(() => (stock() === undefined ? 'stock: …' : stock() === 0 ? 'stock: sold out' : `stock: ${stock()}`));
  const low = computed(() => {
    const n = stock();
    return n !== undefined && n >= 1 && n <= 3;
  });
  const updatesText = computed(() => `${updates()} ${updates() === 1 ? 'update' : 'updates'}`);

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
          <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${close}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
