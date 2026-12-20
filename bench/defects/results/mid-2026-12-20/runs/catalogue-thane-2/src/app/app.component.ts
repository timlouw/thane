import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selectedId = signal<number | null>(null);
  const listTry = signal(0);
  const detailTry = signal(0);

  const list = computed(async () => {
    listTry();
    return await fetchProducts(category());
  });
  const detail = computed(async () => {
    detailTry();
    const id = selectedId();
    if (id === null) return null;
    const product = await fetchProduct(id);
    if (product === null) throw new Error(`product #${id} not found`);
    return product;
  });

  const rows = computed(() => (list.loading() || list.error() ? [] : (list() ?? [])));
  const count = computed(() => rows().length);

  effect(() => {
    if (list.loading() || list.error()) return;
    const items = list();
    const id = selectedId();
    if (items && id !== null && !items.some((p) => p.id === id)) selectedId(null);
  });

  return html`
    <div>
      <button data-testid="category-all" @click=${category('all')}>All</button>
      <button data-testid="category-mugs" @click=${category('mugs')}>Mugs</button>
      <button data-testid="category-shirts" @click=${category('shirts')}>Shirts</button>
    </div>
    <div data-testid="list">
      ${when(
        list.loading(),
        html`<p>loading ${category()}</p>`,
        when(
          list.error(),
          (error) => html`<p>list error: ${error.message}</p>`,
          when(
            rows().length > 0,
            html`<ul>
              ${repeat(
                rows(),
                (p) => html`<li
                  data-testid="product"
                  aria-current=${selectedId() === p.id ? 'true' : null}
                  @click=${selectedId(p.id)}
                >
                  ${p.title} R${p.price.toFixed(2)}
                </li>`,
                { key: 'id' },
              )}
            </ul>`,
            html`<p>no products</p>`,
          ),
        ),
      )}
      ${when(list.error() !== undefined, html`<button data-testid="retry-list" @click=${listTry(listTry() + 1)}>Retry</button>`)}
    </div>
    <p data-testid="count">${count()} ${count() === 1 ? 'product' : 'products'}</p>
    <div data-testid="detail">
      ${when(
        selectedId() !== null,
        html`
          ${when(
            detail.loading(),
            html`<p>loading #${selectedId()}</p>`,
            when(
              detail.error(),
              (error) => html`<p>detail error: ${error.message}</p>`,
              when(
                detail(),
                (d) => html`<h2>${d.title}</h2><p>R${d.price.toFixed(2)}</p><p>${d.description}</p>`,
              ),
            ),
          )}
          <button data-testid="retry-detail" @click=${detailTry(detailTry() + 1)}>Retry</button>
        `,
        html`<p>select a product</p>`,
      )}
    </div>
  `;
});
