import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const price = (value: number) => `R${value.toFixed(2)}`;

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | null>(null);

  const products = computed(async () => await fetchProducts(category()));
  // the rows the list shows now: none while loading or failed
  const rows = computed(() => (products.loading() || products.error() ? [] : (products() ?? [])));

  const detail = computed(async () => {
    const id = selected();
    return id === null ? undefined : await fetchProduct(id);
  });

  // the selection follows the list: once a category's answer shows without it, it is gone
  effect(() => {
    const answer = products();
    if (products.loading() || products.error() || !answer) return;
    const id = untrack(() => selected());
    if (id !== null && !answer.some((product) => product.id === id)) selected(null);
  });

  return html`
    <nav>
      <button type="button" data-testid="category-all" @click=${category('all')}>All</button>
      <button type="button" data-testid="category-mugs" @click=${category('mugs')}>Mugs</button>
      <button type="button" data-testid="category-shirts" @click=${category('shirts')}>Shirts</button>
    </nav>
    <p data-testid="count">${rows().length === 1 ? '1 product' : `${rows().length} products`}</p>
    <section data-testid="list">
      ${when(
        products.loading(),
        html`<p>loading ${category()}</p>`,
        when(
          products.error(),
          (error) => html`
            <div>
              <p>list error: ${error.message}</p>
              <button type="button" data-testid="retry-list" @click=${products.reload()}>Retry</button>
            </div>
          `,
          html`
            <ul>
              ${repeat(
                rows(),
                (product) => html`
                  <li>
                    <button
                      type="button"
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
            </ul>
          `,
        ),
      )}
    </section>
    <section data-testid="detail">
      ${when(
        selected() === null,
        html`<p>select a product</p>`,
        html`
          <div>
            ${when(
              detail.loading(),
              html`<p>loading #${selected()}</p>`,
              when(
                detail.error(),
                (error) => html`<p>detail error: ${error.message}</p>`,
                when(
                  detail() === null,
                  html`<p>detail error: product #${selected()} not found</p>`,
                  when(
                    detail(),
                    (product) => html`
                      <article>
                        <h2>${product.title}</h2>
                        <p>${price(product.price)}</p>
                        <p>${product.description}</p>
                      </article>
                    `,
                  ),
                ),
              ),
            )}
            <button type="button" data-testid="retry-detail" @click=${detail.reload()}>Retry</button>
          </div>
        `,
      )}
    </section>
  `;
});
