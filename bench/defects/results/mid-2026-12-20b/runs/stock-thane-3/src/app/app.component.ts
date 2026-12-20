import { computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

type Product = { id: number; title: string };

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());
  const picked = signal<Product | null>(null);
  const paused = signal(false);
  const stock = signal<number | null>(null);
  const updates = signal(0);

  const pick = (product: Product) => {
    if (picked()?.id === product.id) return;
    stock(null);
    updates(0);
    paused(false);
    picked(product);
  };
  const close = () => {
    picked(null);
    paused(false);
  };

  effect(() => {
    const product = picked();
    if (!product || paused()) return;
    let open = true;
    const stop = watchStock(product.id, (figure) => {
      if (!open) return;
      stock(figure);
      updates(updates() + 1);
    });
    onCleanup(() => {
      open = false;
      stop();
    });
  });

  const stockText = computed(() => {
    const s = stock();
    return s === null ? 'stock: …' : s === 0 ? 'stock: sold out' : `stock: ${s}`;
  });
  const updatesText = computed(() => `${updates()} ${updates() === 1 ? 'update' : 'updates'}`);
  const low = computed(() => {
    const s = stock();
    return s !== null && s >= 1 && s <= 3;
  });

  return html`
    <div data-testid="products">
      ${when(
        products.loading(),
        html`<p>loading products</p>`,
        when(
          products,
          (rows) => html`
            <ul>
              ${repeat(rows, (product) => html`<li data-testid="product" @click=${pick(product)}>${product.title}</li>`, {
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
