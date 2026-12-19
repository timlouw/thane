import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const category = signal<Category>('all');
const selectedId = signal<number | null>(null);

const products = computed(async () => {
  return await fetchProducts(category());
});

const shownRows = computed(() => (products.loading() || products.error() ? [] : (products() ?? [])));

const detail = computed(async () => {
  const id = selectedId();
  if (id === null) return { product: null };
  return { product: await fetchProduct(id) };
});

effect(() => {
  if (products.loading() || products.error()) return;
  const rows = products();
  if (!rows) return;
  const id = untrackedId();
  if (id !== null && !rows.some((row) => row.id === id)) selectedId(null);
});

function untrackedId() {
  return selectedId();
}

const price = (n: number) => `R${n.toFixed(2)}`;

export const App = defineComponent(() => {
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
            shownRows().length === 0,
            html`<p>no products</p>`,
            html`<ul>
              ${repeat(
                shownRows(),
                (item) => html`<li
                  data-testid="product"
                  aria-current=${item.id === selectedId() ? 'true' : null}
                  @click=${selectedId(item.id)}
                >${item.title} ${price(item.price)}</li>`,
                { key: 'id' },
              )}
            </ul>`,
          ),
        ),
      )}
    </div>
    <p data-testid="count">${shownRows().length === 1 ? '1 product' : `${shownRows().length} products`}</p>
    <div data-testid="detail">
      ${when(
        selectedId() === null,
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
      ${when(selectedId() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
    </div>
  `;
});
