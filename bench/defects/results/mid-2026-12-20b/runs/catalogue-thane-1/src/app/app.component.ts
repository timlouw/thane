import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const price = (n: number) => `R${n.toFixed(2)}`;

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | null>(null);

  const products = computed(async (signal) => {
    const rows = await fetchProducts(category());
    void signal;
    return { rows };
  });
  const detail = computed(async (signal) => {
    const id = selected();
    if (id === null) return { product: null };
    const product = await fetchProduct(id);
    void signal;
    return { product };
  });

  const rows = computed(() => {
    if (products.loading() || products.error()) return [];
    return products()?.rows ?? [];
  });
  const count = computed(() => rows().length);

  effect(() => {
    if (products.loading() || products.error()) return;
    const loaded = products();
    if (!loaded) return;
    const id = untrackedSelected();
    if (id !== null && !loaded.rows.some((row) => row.id === id)) selected(null);
  });
  function untrackedSelected() {
    return selected();
  }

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
            html`${repeat(
              rows(),
              (row) => html`<div data-testid="product" aria-current=${selected() === row.id ? 'true' : null} @click=${selected(row.id)}>${row.title} ${price(row.price)}</div>`,
              { key: 'id' },
            )}`,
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
              detail()?.product,
              (product) => html`<h2>${product.title}</h2><p>${price(product.price)}</p><p>${product.description}</p>`,
              html`<p>detail error: product #${selected()} not found</p>`,
            ),
          ),
        )}
        <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
      )}
    </div>
  `;
});
