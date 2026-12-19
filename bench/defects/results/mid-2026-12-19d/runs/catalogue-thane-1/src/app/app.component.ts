import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const category = signal<Category>('all');
const selected = signal<number | null>(null);

const list = computed(async () => fetchProducts(category()));
const detail = computed(async () => {
  const id = selected();
  if (id === null) return null;
  return fetchProduct(id);
});

const rows = computed(() => (list.loading() || list.error() ? [] : (list() ?? [])));
const count = computed(() => rows().length);
const countText = computed(() => `${count()} ${count() === 1 ? 'product' : 'products'}`);

effect(() => {
  if (list.loading() || list.error()) return;
  const loaded = list();
  if (loaded === undefined) return;
  const id = untrackSelected();
  if (id !== null && !loaded.some((p) => p.id === id)) selected(null);
});

function untrackSelected(): number | null {
  return selected();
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
        list.loading(),
        html`<p>loading ${category()}</p>`,
        when(
          list.error(),
          (error) => html`<p>list error: ${error.message}</p>
            <button data-testid="retry-list" @click=${list.reload()}>Retry</button>`,
          when(
            rows().length === 0,
            html`<p>no products</p>`,
            html`<ul>
              ${repeat(
                rows(),
                (p) => html`<li
                  data-testid="product"
                  aria-current=${selected() === p.id ? 'true' : null}
                  @click=${selected(p.id)}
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
    <p data-testid="count">${countText()}</p>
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
              (d) => html`<h2>${d.title}</h2>
                <p>${price(d.price)}</p>
                <p>${d.description}</p>`,
              html`<p>detail error: product #${selected()} not found</p>`,
            ),
          ),
        )}
        <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
      )}
    </div>
  `;
});
