// The reference catalogue in Thane. Each answer is an async computed of what it is asked for: when the category
// or the selection changes a new run starts, and the answer of the run before is dropped.
import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { type Category, fetchProduct, fetchProducts } from '../api.js';

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];
const price = (amount: number): string => `R${amount.toFixed(2)}`;
const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | undefined>(undefined);

  const list = computed(async () => fetchProducts(category()));
  // A new run clears error(), so a failure is the latest run's. Reading it here, whatever loading() says, is what
  // shows Thane that the failure is handled: one that nothing follows is reported as an uncaught error
  const listFailed = computed(() => list.error() !== undefined);
  // The rows the list shows now: none while it loads, and none after a failure
  const rows = computed(() => (list.loading() || listFailed() ? [] : (list() ?? [])));
  const showsRows = computed(() => !list.loading() && !listFailed());

  const detail = computed(async () => {
    const id = selected();
    return id === undefined ? null : fetchProduct(id);
  });
  const detailFailed = computed(() => detail.error() !== undefined);
  const found = computed(() => (detail.loading() || detailFailed() ? undefined : (detail() ?? undefined)));
  const notFound = computed(() => !detail.loading() && !detailFailed() && detail() === null);

  // The selection follows the list: a product the shown rows do not have is no longer selected
  effect(() => {
    const id = selected();
    if (id !== undefined && showsRows() && !rows().some((product) => product.id === id)) selected(undefined);
  });

  return html`
    <nav>
      ${repeat(
        CATEGORIES,
        (name) => html`<button data-testid="category-${name}" @click=${category(name)}>${name}</button>`,
      )}
    </nav>
    <p data-testid="count">${rows().length === 1 ? '1 product' : `${rows().length} products`}</p>
    <section data-testid="list">
      ${when(list.loading(), html`<p>loading ${category()}</p>`)}
      ${when(
        listFailed(),
        html`<p>
          list error: ${message(list.error())}
          <button data-testid="retry-list" @click=${list.reload()}>retry</button>
        </p>`,
      )}
      ${when(showsRows() && rows().length === 0, html`<p>no products</p>`)}
      <ul>
        ${repeat(
          rows(),
          (product) => html`
            <li
              data-testid="product"
              aria-current=${product.id === selected() ? 'true' : 'false'}
              @click=${selected(product.id)}
            >
              ${product.title} ${price(product.price)}
            </li>
          `,
          { key: 'id' },
        )}
      </ul>
    </section>
    <section data-testid="detail">
      ${when(
        selected() === undefined,
        html`<p>select a product</p>`,
        html`
          ${when(detail.loading(), html`<p>loading #${selected()}</p>`)}
          ${when(detailFailed(), html`<p>detail error: ${message(detail.error())}</p>`)}
          ${when(notFound(), html`<p>detail error: product #${selected()} not found</p>`)}
          ${when(
            found(),
            (product) => html`
              <h2>${product.title}</h2>
              <p>${price(product.price)}</p>
              <p>${product.description}</p>
            `,
          )}
          <button data-testid="retry-detail" @click=${detail.reload()}>retry</button>
        `,
      )}
    </section>
  `;
});
