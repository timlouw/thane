import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const category = signal<Category>('all');
const selected = signal<number | null>(null);

const list = computed(async () => fetchProducts(category()));
const detail = computed(async () => {
  const id = selected();
  if (id === null) return undefined;
  return fetchProduct(id);
});

const count = computed(() => {
  if (list.loading() || list.error()) return 0;
  return list()?.length ?? 0;
});

effect(() => {
  if (list.loading() || list.error()) return;
  const rows = list();
  if (!rows) return;
  const current = untrack(() => selected());
  if (current !== null && !rows.some((row) => row.id === current)) selected(null);
});

export const App = defineComponent(() => html`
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
        (error) => html`<p>list error: ${error.message} <button data-testid="retry-list" @click=${list.reload()}>Retry</button></p>`,
        when(
          list(),
          (rows) =>
            when(
              rows.length === 0,
              html`<p>no products</p>`,
              html`<ul>${repeat(
                rows,
                (row) => html`<li data-testid="product" aria-current=${selected() === row.id ? 'true' : null} @click=${selected(row.id)}>${row.title} R${row.price.toFixed(2)}</li>`,
                { key: 'id' },
              )}</ul>`,
            ),
        ),
      ),
    )}
  </div>
  <p data-testid="count">${count()} ${count() === 1 ? 'product' : 'products'}</p>
  <div data-testid="detail">
    ${when(
      selected() === null,
      html`<p>select a product</p>`,
      html`${when(
        detail.loading(),
        html`<p>loading #${selected()}</p>`,
        when(
          detail.error(),
          (error) => html`<p>detail error: ${error.message}</p>`,
          when(
            detail(),
            (product) => html`<h2>${product.title}</h2><p>R${product.price.toFixed(2)}</p><p>${product.description}</p>`,
            html`<p>detail error: product #${selected()} not found</p>`,
          ),
        ),
      )}<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
    )}
  </div>
`);
