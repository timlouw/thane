import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

const price = (n: number) => `R${n.toFixed(2)}`;

export const App = defineComponent(() => {
  const empty = html`<li>no products</li>`;
  const category = signal<Category>('all');
  const selectedId = signal<number | null>(null);

  const products = computed(async (signal) => {
    const list = await fetchProducts(category());
    void signal;
    return list;
  });
  const detail = computed(async (signal) => {
    const id = selectedId();
    if (id === null) return undefined;
    const found = await fetchProduct(id);
    void signal;
    if (found === null) throw new Error(`product #${id} not found`);
    return found;
  });

  const count = computed(() => {
    if (products.loading() || products.error()) return 0;
    return (products() ?? []).length;
  });

  effect(() => {
    if (products.loading() || products.error()) return;
    const rows = products();
    if (rows === undefined) return;
    const id = untrack(selectedId);
    if (id !== null && !rows.some((row) => row.id === id)) selectedId(null);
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
          products,
          html`<ul>
            ${repeat(
              products() ?? [],
              (p) => html`<li
                data-testid="product"
                aria-current=${selectedId() === p.id ? 'true' : null}
                @click=${selectedId(p.id)}
              >
                ${p.title} ${price(p.price)}
              </li>`,
              { key: 'id', empty },
            )}
          </ul>`,
          {
            failed: html`<p>list error: ${products.error()?.message ?? ''}</p>
              <button data-testid="retry-list" @click=${products.reload()}>Retry</button>`,
          },
        ),
      )}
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
              detail,
              (d) => html`<h2>${d?.title}</h2>
                <p>${price(d?.price ?? 0)}</p>
                <p>${d?.description}</p>`,
              { failed: html`<p>detail error: ${detail.error()?.message ?? ''}</p>` },
            ),
          )}
          <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>
        `,
        html`<p>select a product</p>`,
      )}
    </div>
  `;
});
