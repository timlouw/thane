import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, untrack, when } from 'thane';
import { fetchProducts, watchStock } from '../api.js';
import type { Product } from '../api.js';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const App = defineComponent(() => {
  const products = computed(async () => await fetchProducts());

  const picked = signal<Product | null>(null);
  const paused = signal(false);
  const stock = signal<number | undefined>(undefined);
  const updates = signal(0);

  const reset = () => {
    paused(false);
    stock(undefined);
    updates(0);
  };

  const pick = (product: Product) => {
    if (picked()?.id === product.id) return;
    batch(() => {
      picked(product);
      reset();
    });
  };

  const close = () =>
    batch(() => {
      picked(null);
      reset();
    });

  const togglePause = () => paused(!paused());

  // One feed at most: the picked product's, while it is not paused
  effect(() => {
    const product = picked();
    if (!product || paused()) return;
    let open = true;
    const stop = watchStock(product.id, (figure) => {
      if (!open) return;
      untrack(() =>
        batch(() => {
          stock(figure);
          updates(updates() + 1);
        }),
      );
    });
    onCleanup(() => {
      open = false;
      stop();
    });
  });

  return html`
    <section data-testid="products">
      ${when(
        products,
        (loaded) => html`
          <ul>
            ${repeat(
              loaded(),
              (product) => html`<li data-testid="product" @click=${pick(product)}>${product.title}</li>`,
              { key: 'id' },
            )}
          </ul>
        `,
        {
          loading: html`<p>loading products</p>`,
          failed: html`
            <p>products error: ${messageOf(products.error())}</p>
            <button data-testid="retry-products" @click=${products.reload()}>retry</button>
          `,
        },
      )}
    </section>
    <section data-testid="panel">
      ${when(
        picked(),
        (product) => html`
          <div>
            <h2>watching ${product.title}</h2>
            <p data-testid="stock">stock: ${stock() === undefined ? '…' : stock() === 0 ? 'sold out' : stock()}</p>
            <p data-testid="updates">${updates()} ${updates() === 1 ? 'update' : 'updates'}</p>
            ${when(
              stock() !== undefined && (stock() ?? 0) >= 1 && (stock() ?? 0) <= 3,
              html`<span data-testid="badge">low stock</span>`,
            )}
            <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
            <button data-testid="close" @click=${close}>close</button>
          </div>
        `,
        html`<p>pick a product</p>`,
      )}
    </section>
  `;
});
