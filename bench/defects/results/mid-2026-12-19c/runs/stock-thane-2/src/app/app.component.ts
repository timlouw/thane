import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchProducts, watchStock, type Product } from '../api.js';

const products = computed(async () => fetchProducts());
const selected = signal<Product | undefined>(undefined);
const paused = signal(false);
const stock = signal<number | undefined>(undefined);
const updates = signal(0);

const pick = (product: Product) => {
  if (selected()?.id === product.id) return;
  batch(() => {
    selected(product);
    paused(false);
    stock(undefined);
    updates(0);
  });
};
const close = () =>
  batch(() => {
    selected(undefined);
    paused(false);
    stock(undefined);
    updates(0);
  });

export const App = defineComponent(() => {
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

  return html`
    <div data-testid="products">
      ${when(
        products.loading(),
        html`<p>loading products</p>`,
        when(
          products.error(),
          (error) => html`<p>products error: ${error.message}</p>
            <button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
          html`<ul>
            ${repeat(products() ?? [], (product) => html`<li data-testid="product" @click=${pick(product)}>${product.title}</li>`, {
              key: 'id',
            })}
          </ul>`,
        ),
      )}
    </div>
    <div data-testid="panel">
      ${when(
        selected(),
        (product) => html`
          <p>watching ${product.title}</p>
          <p data-testid="stock">stock: ${stock() === undefined ? '…' : stock() === 0 ? 'sold out' : stock()}</p>
          <p data-testid="updates">${updates()} ${updates() === 1 ? 'update' : 'updates'}</p>
          ${when(
            stock() !== undefined && stock()! >= 1 && stock()! <= 3,
            html`<span data-testid="badge">low stock</span>`,
          )}
          <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${close}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
