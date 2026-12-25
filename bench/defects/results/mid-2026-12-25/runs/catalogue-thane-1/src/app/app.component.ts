import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const money = (price: number) => `R${price.toFixed(2)}`;

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | null>(null);

  // A newer run replaces an older one, so only the current category's (or product's) answer shows
  const products = computed(async () => fetchProducts(category()));
  const detail = computed(async () => {
    const id = selected();
    return id === null ? undefined : fetchProduct(id);
  });

  // The category's answer, once it is here: not while loading, nor after a failure
  const answered = computed(() => (products.loading() || products.error() ? undefined : products()));
  const rows = computed(() => answered() ?? []);

  // The selection follows the list
  effect(() => {
    const list = answered();
    if (list && !list.some((product) => product.id === untrack(() => selected()))) selected(null);
  });

  return html`
    <nav>
      <button type="button" data-testid="category-all" aria-pressed=${category() === 'all' ? 'true' : 'false'} @click=${category('all')}>All</button>
      <button type="button" data-testid="category-mugs" aria-pressed=${category() === 'mugs' ? 'true' : 'false'} @click=${category('mugs')}>Mugs</button>
      <button type="button" data-testid="category-shirts" aria-pressed=${category() === 'shirts' ? 'true' : 'false'} @click=${category('shirts')}>Shirts</button>
    </nav>
    <p data-testid="count">${rows().length === 1 ? '1 product' : `${rows().length} products`}</p>
    <div data-testid="list">
      ${when(
        products.loading(),
        html`<p>loading ${category()}</p>`,
        when(
          products.error(),
          (error) => html`<p>list error: ${error.message}</p>`,
          when(
            rows().length === 0,
            html`<p>no products</p>`,
            html`
              <ul>
                ${repeat(
                  rows(),
                  (product) => html`
                    <li data-testid="product" aria-current=${selected() === product.id ? 'true' : null} @click=${selected(product.id)}>
                      <button type="button">${product.title} ${money(product.price)}</button>
                    </li>
                  `,
                  { key: 'id' },
                )}
              </ul>
            `,
          ),
        ),
      )}
    </div>
    ${when(
      !products.loading() && products.error(),
      html`<button type="button" data-testid="retry-list" @click=${products.reload()}>Retry</button>`,
    )}
    <div data-testid="detail">
      ${when(
        detail.loading() && selected() !== null,
        html`<p>loading #${selected()}</p>`,
        when(
          selected() === null,
          html`<p>select a product</p>`,
          when(
            detail.error(),
            (error) => html`<p>detail error: ${error.message}</p>`,
            when(
              detail(),
              (product) => html`
                <article>
                  <h2>${product.title}</h2>
                  <p>${money(product.price)}</p>
                  <p>${product.description}</p>
                </article>
              `,
              html`<p>detail error: product #${selected()} not found</p>`,
            ),
          ),
        ),
      )}
    </div>
    ${when(
      selected() !== null,
      html`<button type="button" data-testid="retry-detail" @click=${detail.reload()}>Reload</button>`,
    )}
  `;
});
