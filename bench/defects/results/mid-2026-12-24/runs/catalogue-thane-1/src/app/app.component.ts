import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const price = (amount: number) => `R${amount.toFixed(2)}`;

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | null>(null);

  const products = computed(async () => await fetchProducts(category()));
  const detail = computed(async () => {
    const id = selected();
    return id === null ? null : await fetchProduct(id);
  });

  // The rows the list shows now: none while loading or failed
  const rows = computed(() => (products.loading() || products.error() ? [] : (products() ?? [])));

  // A list that has loaded without the selected product ends the selection
  effect(() => {
    if (products.loading() || products.error()) return;
    const loaded = products();
    if (loaded && !loaded.some((product) => product.id === untrack(selected))) selected(null);
  });

  return html`
    <nav>
      <button data-testid="category-all" aria-pressed="${category() === 'all'}" @click=${category('all')}>All</button>
      <button data-testid="category-mugs" aria-pressed="${category() === 'mugs'}" @click=${category('mugs')}>Mugs</button>
      <button data-testid="category-shirts" aria-pressed="${category() === 'shirts'}" @click=${category('shirts')}>
        Shirts
      </button>
    </nav>
    <p data-testid="count">${rows().length} ${rows().length === 1 ? 'product' : 'products'}</p>
    <div data-testid="list">
      ${when(
        products.loading(),
        html`<p>loading ${category()}</p>`,
        when(
          products.error(),
          (error) => html`<p>list error: ${error.message}</p>`,
          html`
            <ul>
              ${repeat(
                rows(),
                (product) => html`
                  <li>
                    <button
                      data-testid="product"
                      aria-current=${selected() === product.id ? 'true' : null}
                      @click=${selected(product.id)}
                    >
                      ${product.title} ${price(product.price)}
                    </button>
                  </li>
                `,
                { key: 'id' },
              )}
            </ul>
            ${when(rows().length === 0, html`<p>no products</p>`)}
          `,
        ),
      )}
    </div>
    ${when(
      !products.loading() && products.error(),
      html`<button data-testid="retry-list" @click=${products.reload()}>Retry list</button>`,
    )}
    <div data-testid="detail">
      ${when(
        selected() === null,
        html`<p>select a product</p>`,
        when(
          detail.loading(),
          html`<p>loading #${selected()}</p>`,
          when(
            detail.error(),
            (error) => html`<p>detail error: ${error.message}</p>`,
            when(
              detail(),
              (product) => html`
                <div>
                  <h2>${product.title}</h2>
                  <p>${price(product.price)}</p>
                  <p>${product.description}</p>
                </div>
              `,
              html`<p>detail error: product #${selected()} not found</p>`,
            ),
          ),
        ),
      )}
    </div>
    ${when(selected() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry detail</button>`)}
  `;
});
