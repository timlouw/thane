import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

type Product = { id: number; title: string };

export const App = defineComponent(() => {
  const products = computed(async () => fetchProducts());
  const picked = signal<Product | null>(null);
  const paused = signal(false);
  const stock = signal<number | null>(null);
  const updates = signal(0);

  effect(() => {
    const product = picked();
    if (!product || paused()) return;
    let open = true;
    const close = watchStock(product.id, (n) => {
      if (!open) return;
      batch(() => {
        stock(n);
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
      stock(null);
      updates(0);
      paused(false);
      picked(product);
    });
  };
  const closePanel = () => {
    batch(() => {
      picked(null);
      paused(false);
      stock(null);
      updates(0);
    });
  };

  const stockText = computed(() => {
    const n = stock();
    return n === null ? '…' : n === 0 ? 'sold out' : `${n}`;
  });
  const updatesText = computed(() => (updates() === 1 ? '1 update' : `${updates()} updates`));
  const low = computed(() => {
    const n = stock();
    return n !== null && n >= 1 && n <= 3;
  });

  return html`
    <div data-testid="products">
      ${when(
        products.loading(),
        html`<p>loading products</p>`,
        when(
          products,
          (list) => html`
            ${repeat(list, (p) => html`<div data-testid="product" @click=${pick(p)}>${p.title}</div>`, { key: 'id' })}
          `,
          {
            failed: html`
              <p>products error: ${products.error()?.message ?? ''}</p>
              <button data-testid="retry-products" @click=${products.reload()}>retry</button>
            `,
          },
        ),
      )}
    </div>
    <div data-testid="panel">
      ${when(
        picked(),
        (p) => html`
          <p>watching ${p.title}</p>
          <p data-testid="stock">stock: ${stockText()}</p>
          <p data-testid="updates">${updatesText()}</p>
          ${when(low(), html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${closePanel}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
