import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());
  const pickedId = signal<number | undefined>(undefined);
  const pickedTitle = signal('');
  const paused = signal(false);
  const stock = signal<number | undefined>(undefined);
  const updates = signal(0);

  const stockText = computed(() => {
    const s = stock();
    return s === undefined ? 'stock: …' : s === 0 ? 'stock: sold out' : `stock: ${s}`;
  });
  const updatesText = computed(() => (updates() === 1 ? '1 update' : `${updates()} updates`));
  const low = computed(() => {
    const s = stock();
    return s !== undefined && s >= 1 && s <= 3;
  });

  effect(() => {
    const id = pickedId();
    if (id === undefined || paused()) return;
    let open = true;
    const close = watchStock(id, (n) => {
      if (!open) return;
      batch(() => {
        stock(n);
        updates(untrack(() => updates()) + 1);
      });
    });
    onCleanup(() => {
      open = false;
      close();
    });
  });

  const pick = (id: number, title: string) => {
    if (untrack(() => pickedId()) === id) return;
    batch(() => {
      pickedId(id);
      pickedTitle(title);
      paused(false);
      stock(undefined);
      updates(0);
    });
  };
  const closePanel = () => {
    batch(() => {
      pickedId(undefined);
      paused(false);
      stock(undefined);
      updates(0);
    });
  };
  const toggle = () => paused(!paused());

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
                (p) => html`<li data-testid="product" @click=${pick(p.id, p.title)}>${p.title}</li>`,
                { key: 'id' },
              )}
            </ul>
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
        pickedId() !== undefined,
        html`
          <p>watching ${pickedTitle()}</p>
          <p data-testid="stock">${stockText()}</p>
          <p data-testid="updates">${updatesText()}</p>
          ${when(low(), html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${toggle}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${closePanel}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
