import { computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

type Picked = { id: number; title: string };

export const App = defineComponent(() => {
  const products = computed(async () => fetchProducts());
  const picked = signal<Picked | null>(null);
  const paused = signal(false);
  const stock = signal<number | null>(null);
  const updates = signal(0);

  const pick = (product: Picked) => {
    const current = picked();
    if (current !== null && current.id === product.id) return;
    stock(null);
    updates(0);
    paused(false);
    picked(product);
  };
  const close = () => {
    picked(null);
    paused(false);
    stock(null);
    updates(0);
  };

  effect(() => {
    const current = picked();
    if (current === null || paused()) return;
    let open = true;
    const stop = watchStock(current.id, (figure) => {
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
    const value = stock();
    return value === null ? 'stock: …' : value === 0 ? 'stock: sold out' : `stock: ${value}`;
  });
  const updatesText = computed(() => (updates() === 1 ? '1 update' : `${updates()} updates`));
  const title = computed(() => picked()?.title ?? "");
  const low = computed(() => {
    const value = stock();
    return value !== null && value >= 1 && value <= 3;
  });

  return html`
    <div data-testid="products">
      ${when(
        products.loading(),
        html`<p>loading products</p>`,
        when(
          products,
          (list) => html`
            <ul>
              ${repeat(
                list,
                (product) => html`<li data-testid="product" @click=${pick(product)}>${product.title}</li>`,
                { key: 'id' },
              )}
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
        html`
          <p>watching ${title()}</p>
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
