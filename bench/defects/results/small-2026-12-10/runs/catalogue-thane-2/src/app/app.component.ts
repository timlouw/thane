import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const price = (amount: number) => `R${amount.toFixed(2)}`;
const messageOf = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure));

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | null>(null);

  // The list: reloads when the category changes; a superseded answer never shows
  const products = computed(async () => fetchProducts(category()));
  // The rows the list shows now: none while it loads or has failed
  const rows = computed(() => (products.loading() || products.error() ? [] : (products() ?? [])));
  const countText = computed(() => `${rows().length} ${rows().length === 1 ? 'product' : 'products'}`);

  // The detail: loads the selected product; nothing is fetched when nothing is selected
  const detail = computed(async () => {
    const id = selected();
    if (id === null) return null;
    return fetchProduct(id);
  });

  // The selection follows the list: once the list shows its rows, a selected product not among them is dropped
  effect(() => {
    if (products.loading() || products.error()) return;
    const list = products();
    if (!list) return;
    const id = untrack(() => selected());
    if (id !== null && !list.some((product) => product.id === id)) selected(null);
  });

  return html`
    <nav>
      <button data-testid="category-all" @click=${category('all')}>All</button>
      <button data-testid="category-mugs" @click=${category('mugs')}>Mugs</button>
      <button data-testid="category-shirts" @click=${category('shirts')}>Shirts</button>
    </nav>

    <div data-testid="list">
      ${when(
        products.loading(),
        html`<p>loading ${category()}</p>`,
        html`${when(
          products.error(),
          (failure) => html`
            <p>list error: ${messageOf(failure)}</p>
            <button data-testid="retry-list" @click=${products.reload()}>Retry</button>
          `,
          html`
            <ul>
              ${repeat(
                rows(),
                (product) => html`
                  <li
                    data-testid="product"
                    aria-current=${selected() === product.id ? 'true' : 'false'}
                    @click=${selected(product.id)}
                  >
                    ${product.title} ${price(product.price)}
                  </li>
                `,
                { key: 'id', empty: html`<li>no products</li>` },
              )}
            </ul>
          `,
        )}`,
      )}
    </div>

    <p data-testid="count">${countText()}</p>

    <section data-testid="detail">
      ${when(
        selected(),
        (id) => html`
          ${when(
            detail.loading(),
            html`<p>loading #${id}</p>`,
            html`${when(
              detail.error(),
              (failure) => html`<p>detail error: ${messageOf(failure)}</p>`,
              html`${when(
                detail(),
                (found) => html`
                  <h2>${found.title}</h2>
                  <p>${price(found.price)}</p>
                  <p>${found.description}</p>
                `,
                html`<p>detail error: product #${id} not found</p>`,
              )}`,
            )}`,
          )}
          <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>
        `,
        html`<p>select a product</p>`,
      )}
    </section>
  `;
});
