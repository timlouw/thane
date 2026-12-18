// The reference catalogue in Thane. Each answer is an async computed of what it is asked for: when the category
// or the selection changes a new run starts, and the answer of the run before is dropped. Each is shown as loading
// on every run, and then by its state: when(x.loading(), …, when(x, ready, { failed })).
import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { type Category, fetchProduct, fetchProducts } from '../api.js';

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];
const price = (amount: number): string => `R${amount.toFixed(2)}`;
export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | undefined>(undefined);

  const list = computed(async () => fetchProducts(category()));
  // Whether the list shows its rows now: not while it loads, and not after a failure
  const showsRows = computed(() => !list.loading() && list.error() === undefined);
  const rows = computed(() => (showsRows() ? (list() ?? []) : []));

  const detail = computed(async () => {
    const id = selected();
    return id === undefined ? null : fetchProduct(id);
  });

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
      ${when(
        list.loading(),
        html`<p>loading ${category()}</p>`,
        when(
          list,
          (loaded) => html`
            ${when(loaded().length === 0, html`<p>no products</p>`)}
            <ul>
              ${repeat(
                loaded(),
                (product) => html`
                  <li
                    data-testid="product"
                    aria-current=${product.id === selected() ? 'true' : undefined}
                    @click=${selected(product.id)}
                  >
                    ${product.title} ${price(product.price)}
                  </li>
                `,
                { key: 'id' },
              )}
            </ul>
          `,
          {
            failed: html`<p>
              list error: ${list.error()?.message}
              <button data-testid="retry-list" @click=${list.reload()}>retry</button>
            </p>`,
          },
        ),
      )}
    </section>
    <section data-testid="detail">
      ${when(
        selected() === undefined,
        html`<p>select a product</p>`,
        html`
          ${when(
            detail.loading(),
            html`<p>loading #${selected()}</p>`,
            when(
              detail,
              when(
                detail(),
                (product) => html`
                  <h2>${product.title}</h2>
                  <p>${price(product.price)}</p>
                  <p>${product.description}</p>
                `,
                html`<p>detail error: product #${selected()} not found</p>`,
              ),
              { failed: html`<p>detail error: ${detail.error()?.message}</p>` },
            ),
          )}
          <button data-testid="retry-detail" @click=${detail.reload()}>retry</button>
        `,
      )}
    </section>
  `;
});
