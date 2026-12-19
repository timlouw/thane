import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

const category = signal<Category>('all');
const selected = signal<number | undefined>(undefined);

const products = computed(async () => fetchProducts(category()));
const detail = computed(async () => {
  const id = selected();
  if (id === undefined) return undefined;
  return { product: await fetchProduct(id) };
});

const rowCount = () => {
  if (products.loading() || products.error()) return 0;
  return products()?.length ?? 0;
};
const countText = () => `${rowCount()} ${rowCount() === 1 ? 'product' : 'products'}`;
const price = (n: number) => `R${n.toFixed(2)}`;

effect(() => {
  if (products.loading() || products.error()) return;
  const rows = products();
  const id = selected();
  if (rows === undefined || id === undefined) return;
  if (!rows.some((row) => row.id === id)) selected(undefined);
});

export const App = defineComponent(() => ({
  template: html`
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
          products,
          (rows) => html`<div>
            ${repeat(
              rows,
              (row) => html`<div data-testid="product" aria-current=${selected() === row.id ? 'true' : null} @click=${selected(row.id)}>${row.title} ${price(row.price)}</div>`,
              { key: 'id', empty: html`<p>no products</p>` },
            )}
          </div>`,
          {
            failed: html`<p>list error: ${products.error()?.message}</p>
              <button data-testid="retry-list" @click=${products.reload()}>Retry</button>`,
          },
        ),
      )}
    </div>
    <p data-testid="count">${countText()}</p>
    <div data-testid="detail">
      ${when(
        selected() === undefined,
        html`<p>select a product</p>`,
        when(
          detail.loading(),
          html`<p>loading #${selected()}</p>`,
          when(
            detail,
            (d) => html`${when(
              d?.product,
              (p) => html`<h2>${p.title}</h2><p>${price(p.price)}</p><p>${p.description}</p>`,
              html`<p>detail error: product #${selected()} not found</p>`,
            )}
            <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
            {
              failed: html`<p>detail error: ${detail.error()?.message}</p>
                <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
            },
          ),
        ),
      )}
    </div>
  `,
}));
