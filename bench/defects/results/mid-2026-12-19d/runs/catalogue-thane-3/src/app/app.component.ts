import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selected = signal<number | null>(null);

  const products = computed(async () => {
    return await fetchProducts(category());
  });
  const detail = computed(async () => {
    const id = selected();
    if (id === null) throw new Error("nothing selected");
    const found = await fetchProduct(id);
    if (found === null) throw new Error(`product #${id} not found`);
    return found;
  });

  const count = computed(() => {
    if (products.loading() || products.error()) return 0;
    return products()?.length ?? 0;
  });

  effect(() => {
    if (products.loading() || products.error()) return;
    const rows = products();
    if (!rows) return;
    const id = untrack(() => selected());
    if (id !== null && !rows.some((p) => p.id === id)) selected(null);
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
          (rows) => html`
            <ul>
              ${repeat(
                rows,
                (p) => html`<li
                  data-testid="product"
                  aria-current=${selected() === p.id ? 'true' : null}
                  @click=${selected(p.id)}
                >${p.title} R${p.price.toFixed(2)}</li>`,
                { key: 'id', empty: html`<li>no products</li>` },
              )}
            </ul>
          `,
          {
            failed: html`<p>list error: ${products.error()?.message}</p>
              <button data-testid="retry-list" @click=${products.reload()}>Retry</button>`,
          },
        ),
      )}
    </div>
    <p data-testid="count">${count()} ${count() === 1 ? 'product' : 'products'}</p>
    <div data-testid="detail">
      ${when(
        selected() === null,
        html`<p>select a product</p>`,
        when(
          detail.loading(),
          html`<p>loading #${selected()}</p>`,
          when(
            detail,
            (d) => html`<h2>${d.title}</h2><p>R${d.price.toFixed(2)}</p><p>${d.description}</p>`,
            {
              failed: html`<p>detail error: ${detail.error()?.message}</p>`,
            },
          ),
        ),
      )}
      ${when(selected() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
    </div>
  `;
});
