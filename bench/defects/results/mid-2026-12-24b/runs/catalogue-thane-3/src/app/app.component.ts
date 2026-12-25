import { computed, css, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const price = (value: number) => `R${value.toFixed(2)}`;

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selectedId = signal<number | null>(null);

  const products = computed(async () => await fetchProducts(category()));
  // the rows the list shows now: none while loading or failed
  const rows = computed(() => (products.loading() || products.error() ? [] : (products() ?? [])));

  const detail = computed(async () => {
    const id = selectedId();
    return id === null ? undefined : await fetchProduct(id);
  });

  // the selection follows the list, once the list shows the rows of a category
  effect(() => {
    const id = selectedId();
    const loaded = products();
    if (id === null || !loaded || products.loading() || products.error()) return;
    if (!loaded.some((product) => product.id === id)) selectedId(null);
  });

  return {
    template: html`
      <nav>
        <button data-testid="category-all" class:active=${category() === 'all'} @click=${category('all')}>All</button>
        <button data-testid="category-mugs" class:active=${category() === 'mugs'} @click=${category('mugs')}>Mugs</button>
        <button data-testid="category-shirts" class:active=${category() === 'shirts'} @click=${category('shirts')}>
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
            (error) => html`
              <div>
                <p>list error: ${error.message}</p>
                <button data-testid="retry-list" @click=${products.reload()}>Retry</button>
              </div>
            `,
            html`
              <ul>
                ${repeat(
                  rows(),
                  (product) => html`
                    <li>
                      <button
                        data-testid="product"
                        aria-current=${selectedId() === product.id ? 'true' : null}
                        @click=${selectedId(product.id)}
                      >
                        ${product.title} ${price(product.price)}
                      </button>
                    </li>
                  `,
                  { key: 'id', empty: html`<li>no products</li>` },
                )}
              </ul>
            `,
          ),
        )}
      </div>
      <section data-testid="detail" class:busy=${detail.loading()}>
        ${when(
          selectedId() === null,
          html`<p>select a product</p>`,
          html`
            <div>
              ${when(
                detail.loading(),
                html`<p>loading #${selectedId()}</p>`,
                when(
                  detail.error(),
                  (error) => html`<p>detail error: ${error.message}</p>`,
                  when(
                    detail(),
                    (product) => html`
                      <article>
                        <h2>${product.title}</h2>
                        <p>${price(product.price)}</p>
                        <p>${product.description}</p>
                      </article>
                    `,
                    html`<p>detail error: product #${selectedId()} not found</p>`,
                  ),
                ),
              )}
              <button data-testid="retry-detail" @click=${detail.reload()}>Reload</button>
            </div>
          `,
        )}
      </section>
    `,
    styles: css`
      .active,
      [aria-current='true'] {
        font-weight: bold;
      }
      .busy {
        opacity: 0.6;
      }
    `,
  };
});
