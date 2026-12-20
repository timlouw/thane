import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

type Product = { id: number; title: string };

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());
  const picked = signal<Product | null>(null);
  const stock = signal<number | null>(null);
  const updates = signal(0);
  const paused = signal(false);

  const pick = (product: Product) => {
    if (picked()?.id === product.id) return;
    batch(() => {
      picked(product);
      stock(null);
      updates(0);
      paused(false);
    });
  };
  const close = () => {
    batch(() => {
      picked(null);
      stock(null);
      updates(0);
      paused(false);
    });
  };
  const toggle = () => paused(!paused());

  effect(() => {
    const product = picked();
    if (!product || paused()) return;
    const stop = watchStock(product.id, (n) => {
      if (picked()?.id !== product.id) return;
      batch(() => {
        stock(n);
        updates(updates() + 1);
      });
    });
    onCleanup(stop);
  });

  const stockText = computed(() => (stock() === null ? '…' : stock() === 0 ? 'sold out' : `${stock()}`));
  const low = computed(() => {
    const n = stock();
    return n !== null && n >= 1 && n <= 3;
  });
  const updatesText = computed(() => (updates() === 1 ? '1 update' : `${updates()} updates`));
  const pauseText = computed(() => (paused() ? 'resume' : 'pause'));

  return html`
    <div data-testid="products">
      ${when(
        products.loading(),
        html`<p>loading products</p>`,
        when(
          products,
          (list) => html`
            <ul>
              ${repeat(list, (product) => html`<li data-testid="product" @click=${pick(product)}>${product.title}</li>`, {
                key: 'id',
              })}
            </ul>
          `,
          {
            failed: html`<p>products error: ${products.error()?.message}</p>
              <button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
          },
        ),
      )}
    </div>
    <div data-testid="panel">
      ${when(
        picked(),
        (product) => html`
          <p>watching ${product.title}</p>
          <p data-testid="stock">stock: ${stockText()}</p>
          <p data-testid="updates">${updatesText()}</p>
          ${when(low(), html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${toggle}>${pauseText()}</button>
          <button data-testid="close" @click=${close}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
