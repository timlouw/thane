import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const price = (n: number) => `R${n.toFixed(2)}`;

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selectedId = signal<number | undefined>(undefined);

  const products = computed(async () => fetchProducts(category()));
  const detail = computed(async () => {
    const id = selectedId();
    if (id === undefined) return undefined;
    return { product: await fetchProduct(id) };
  });

  const rows = computed(() => (products.loading() || products.error() ? [] : (products() ?? [])));
  const count = computed(() => `${rows().length} ${rows().length === 1 ? 'product' : 'products'}`);

  effect(() => {
    if (products.loading() || products.error()) return;
    const list = products();
    if (!list) return;
    const id = untrack(selectedId);
    if (id !== undefined && !list.some((p) => p.id === id)) selectedId(undefined);
  });

  return html`
    <div>
      <button data-testid="category-all" @click=${category('all')}>All</button>
      <button data-testid="category-mugs" @click=${category('mugs')}>Mugs</button>
      <button data-testid="category-shirts" @click=${category('shirts')}>Shirts</button>
    </div>
    <div data-testid="list">
      ${when(
        products.loading(),
        html`<p>loading ${category()}</p>`,
        when(
          products.error(),
          (error) => html`<p>list error: ${error.message}</p><button data-testid="retry-list" @click=${products.reload()}>Retry</button>`,
          when(
            rows().length === 0,
            html`<p>no products</p>`,
            html`<ul>
              ${repeat(
                rows(),
                (p) => html`<li
                  data-testid="product"
                  aria-current=${selectedId() === p.id ? 'true' : null}
                  @click=${selectedId(p.id)}
                >
                  ${p.title} ${price(p.price)}
                </li>`,
                { key: 'id' },
              )}
            </ul>`,
          ),
        ),
      )}
    </div>
    <p data-testid="count">${count()}</p>
    <div data-testid="detail">
      ${when(
        selectedId() === undefined,
        html`<p>select a product</p>`,
        when(
          detail.loading(),
          html`<p>loading #${selectedId()}</p>`,
          when(
            detail.error(),
            (error) => html`<p>detail error: ${error.message}</p>`,
            when(
              detail()?.product,
              (p) => html`<h2>${p.title}</h2><p>${price(p.price)}</p><p>${p.description}</p>`,
              html`<p>detail error: product #${selectedId()} not found</p>`,
            ),
          ),
        ),
      )}
      ${when(selectedId() !== undefined, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
    </div>
  `;
});
