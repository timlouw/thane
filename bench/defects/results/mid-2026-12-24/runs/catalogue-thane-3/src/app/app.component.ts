import { computed, css, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const price = (value: number) => `R${value.toFixed(2)}`;

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | null>(null);

  const products = computed(async () => await fetchProducts(category()));
  const detail = computed(async () => {
    const id = selected();
    return id === null ? null : await fetchProduct(id);
  });

  // the rows the list shows now
  const rows = computed(() => (products.loading() || products.error() ? [] : (products() ?? [])));

  // the selection follows the list, once it shows an answer
  effect(() => {
    if (products.loading() || products.error()) return;
    const list = products();
    const id = untrack(() => selected());
    if (list && id !== null && !list.some((product) => product.id === id)) selected(null);
  });

  return {
    template: html`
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
      </div>
      <section data-testid="detail">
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
                  <article>
                    <h2>${product.title}</h2>
                    <p>${price(product.price)}</p>
                    <p>${product.description}</p>
                  </article>
                `,
                html`<p>detail error: product #${selected()} not found</p>`,
              ),
            ),
          ),
        )}
      </section>
      ${when(selected() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Reload detail</button>`)}
    `,
    styles: css`
      [aria-current='true'],
      [aria-pressed='true'] {
        font-weight: bold;
      }
    `,
  };
});
