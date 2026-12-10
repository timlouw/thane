// The reference stock watcher in Thane. The feed is an effect of the product that is picked and of the pause:
// onCleanup() closes the feed before the effect's next run and when the component goes, so a feed is open exactly
// while the panel shows its product and is not paused.
import { batch, computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { type Product, fetchProducts, watchStock } from '../api.js';

const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

export const App = defineComponent(() => {
  const products = computed(async () => fetchProducts());
  const failed = computed(() => products.error() !== undefined);
  const rows = computed(() => (products.loading() || failed() ? [] : (products() ?? [])));

  const picked = signal<Product | undefined>(undefined);
  const paused = signal(false);
  const stock = signal<number | undefined>(undefined);
  const updates = signal(0);
  const low = computed(() => (stock() ?? 0) >= 1 && (stock() ?? 0) <= 3);
  const stockText = computed(() => (stock() === undefined ? '…' : stock() === 0 ? 'sold out' : String(stock())));

  const pick = (product: Product): void => {
    if (picked()?.id === product.id) return;
    batch(() => {
      picked(product);
      paused(false);
      stock(undefined);
      updates(0);
    });
  };
  const close = (): void =>
    batch(() => {
      picked(undefined);
      paused(false);
    });

  effect(() => {
    const product = picked();
    if (product === undefined || paused()) return;
    const stop = watchStock(product.id, (figure) =>
      batch(() => {
        stock(figure);
        updates(updates() + 1);
      }),
    );
    onCleanup(stop);
  });

  return html`
    <section data-testid="products">
      ${when(products.loading(), html`<p>loading products</p>`)}
      ${when(
        failed(),
        html`<p>
          products error: ${message(products.error())}
          <button data-testid="retry-products" @click=${products.reload()}>retry</button>
        </p>`,
      )}
      <ul>
        ${repeat(rows(), (product) => html`<li data-testid="product" @click=${pick(product)}>${product.title}</li>`, {
          key: 'id',
        })}
      </ul>
    </section>
    <section data-testid="panel">
      ${when(
        picked(),
        (product) => html`
          <h2>watching ${product.title}</h2>
          <p data-testid="stock">stock: ${stockText()}</p>
          <p data-testid="updates">${updates() === 1 ? '1 update' : `${updates()} updates`}</p>
          ${when(low(), html`<p data-testid="badge">low stock</p>`)}
          <button data-testid="pause" @click=${paused(!paused())}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${close}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </section>
  `;
});
