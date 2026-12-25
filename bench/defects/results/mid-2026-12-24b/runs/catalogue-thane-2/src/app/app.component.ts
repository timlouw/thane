import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const price = (value: number) => `R${value.toFixed(2)}`;

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | null>(null);

  const products = computed(async () => await fetchProducts(category()));
  // only the rows the list shows now: none while loading or failed
  const rows = computed(() => (products.loading() || products.error() ? [] : (products() ?? [])));
  const detail = computed(async () => {
    const id = selected();
    return id === null ? undefined : await fetchProduct(id);
  });

  // the selection is dropped when the list shows rows without it; loading and failure leave it
  effect(() => {
    if (products.loading() || products.error()) return;
    const shown = products() ?? [];
    const id = untrack(() => selected());
    if (id !== null && !shown.some((product) => product.id === id)) selected(null);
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
    <section data-testid="list">
      ${when(
        products.loading(),
        html`<p>loading ${category()}</p>`,
        html`<div>
          ${when(
            products.error(),
            (error) => html`<div>
              <p>list error: ${error.message}</p>
              <button data-testid="retry-list" @click=${products.reload()}>Retry</button>
            </div>`,
            html`<ul>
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
                { key: 'id', empty: html`<li>no products</li>` },
              )}
            </ul>`,
          )}
        </div>`,
      )}
    </section>
    <section data-testid="detail">
      ${when(
        selected() !== null,
        html`<div>
          <button data-testid="retry-detail" @click=${detail.reload()}>Reload</button>
          ${when(
            detail.loading(),
            html`<p>loading #${selected()}</p>`,
            html`<div>
              ${when(
                detail.error(),
                (error) => html`<p>detail error: ${error.message}</p>`,
                html`<div>
                  ${when(
                    detail(),
                    (product) => html`<div>
                      <h2>${product.title}</h2>
                      <p>${price(product.price)}</p>
                      <p>${product.description}</p>
                    </div>`,
                    html`<p>detail error: product #${selected()} not found</p>`,
                  )}
                </div>`,
              )}
            </div>`,
          )}
        </div>`,
        html`<p>select a product</p>`,
      )}
    </section>
  `;
});
