import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts } from '../api.js';
import type { Category } from '../api.js';

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | null>(null);

  const list = computed(async () => {
    const current = category();
    return await fetchProducts(current);
  });

  const detail = computed(async () => {
    const id = selected();
    if (id === null) return null;
    return await fetchProduct(id);
  });

  effect(() => {
    if (list.loading() || list.error()) return;
    const rows = list();
    const id = untrack(selected);
    if (rows && id !== null && !rows.some((row) => row.id === id)) selected(null);
  });

  const count = () => {
    if (list.loading() || list.error()) return 0;
    return list()?.length ?? 0;
  };
  const price = (n: number) => `R${n.toFixed(2)}`;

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
          list,
          (rows) =>
            html`${when(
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
            )}`,
          {
            failed: html`<p>list error: ${list.error()?.message}</p>
              <button data-testid="retry-list" @click=${list.reload()}>Retry</button>`,
          },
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
              detail,
              (d) => html`${when(d(), (p) => html`<h2>${p.title}</h2>
                <p>${price(p.price)}</p>
                <p>${p.description}</p>`, html`<p>detail error: product #${selected()} not found</p>`)}`,
              {
                failed: html`<p>detail error: ${detail.error()?.message}</p>`,
              },
            ),
          )}
          <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
      )}
    </div>
  `;
});
