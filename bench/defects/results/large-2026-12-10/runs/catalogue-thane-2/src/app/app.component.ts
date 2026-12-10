import { computed, css, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const price = (amount: number) => `R${amount.toFixed(2)}`;
const message = (thrown: unknown) => (thrown instanceof Error ? thrown.message : String(thrown));

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | undefined>(undefined);

  const products = computed(async () => await fetchProducts(category()));
  const detail = computed(async () => {
    const id = selected();
    return id === undefined ? undefined : await fetchProduct(id);
  });

  // The list's state: loading, failed, or the rows of the current category's answer
  const listLoading = computed(() => products.loading());
  const listFailed = computed(() => products.error() !== undefined && !products.loading());
  const rows = computed(() => (products.error() !== undefined || products.loading() ? undefined : products()));
  const count = computed(() => rows()?.length ?? 0);

  // The detail's state, for the product selected now
  const detailLoading = computed(() => selected() !== undefined && detail.loading());
  const detailFailed = computed(
    () => detail.error() !== undefined && selected() !== undefined && !detail.loading(),
  );
  const detailMissing = computed(
    () => selected() !== undefined && !detail.loading() && detail.error() === undefined && detail() === null,
  );
  const product = computed(() => {
    const id = selected();
    if (id === undefined || detail.loading() || detail.error() !== undefined) return undefined;
    const shown = detail();
    return shown && shown.id === id ? shown : undefined;
  });

  // The selection follows the list: once rows show and the selected product is not among them, nothing is selected
  effect(() => {
    const shown = rows();
    const id = selected();
    if (shown !== undefined && id !== undefined && !shown.some((item) => item.id === id)) selected(undefined);
  });

  return {
    template: html`
      <nav>
        <button data-testid="category-all" aria-pressed=${category() === 'all' ? 'true' : 'false'} @click=${category('all')}>
          All
        </button>
        <button data-testid="category-mugs" aria-pressed=${category() === 'mugs' ? 'true' : 'false'} @click=${category('mugs')}>
          Mugs
        </button>
        <button
          data-testid="category-shirts"
          aria-pressed=${category() === 'shirts' ? 'true' : 'false'}
          @click=${category('shirts')}
        >
          Shirts
        </button>
      </nav>
      <main>
        <section class="products">
          <p data-testid="count">${count()} ${count() === 1 ? 'product' : 'products'}</p>
          <div data-testid="list">
            ${when(listLoading(), html`<p>loading ${category()}</p>`)}
            ${when(listFailed(), html`<p>list error: ${message(products.error())}</p>`)}
            ${when(
              rows() !== undefined,
              html`<ul>
                ${repeat(
                  rows() ?? [],
                  (item) => html`
                    <li
                      data-testid="product"
                      aria-current=${selected() === item.id ? 'true' : 'false'}
                      class:selected=${selected() === item.id}
                      @click=${selected(item.id)}
                    >
                      ${item.title} ${price(item.price)}
                    </li>
                  `,
                  { key: 'id', empty: html`<li>no products</li>` },
                )}
              </ul>`,
            )}
          </div>
          ${when(listFailed(), html`<button data-testid="retry-list" @click=${products.reload()}>Retry</button>`)}
        </section>
        <section class="detail">
          <div data-testid="detail">
            ${when(selected() === undefined, html`<p>select a product</p>`)}
            ${when(detailLoading(), html`<p>loading #${selected()}</p>`)}
            ${when(detailFailed(), html`<p>detail error: ${message(detail.error())}</p>`)}
            ${when(detailMissing(), html`<p>detail error: product #${selected()} not found</p>`)}
            ${when(
              product(),
              (shown) => html`
                <article>
                  <h2>${shown.title}</h2>
                  <p>${price(shown.price)}</p>
                  <p>${shown.description}</p>
                </article>
              `,
            )}
          </div>
          ${when(
            selected() !== undefined,
            html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
          )}
        </section>
      </main>
    `,
    styles: css`
      li {
        cursor: pointer;
      }
      .selected {
        font-weight: bold;
      }
    `,
  };
});
