import { computed, defineComponent, effect, html, repeat, signal, when } from 'thane';
import { fetchProduct, fetchProducts, type Category } from '../api.js';

export const App = defineComponent(() => {
  const category = signal<Category>('all');
  const selectedId = signal<number | null>(null);

  const list = computed(async () => {
    const wanted = category();
    return await fetchProducts(wanted);
  });
  const rows = computed(() => (list.loading() || list.error() ? [] : (list() ?? [])));
  const count = computed(() => rows().length);

  const detail = computed(async () => {
    const id = selectedId();
    if (id === null) return { found: null };
    return { found: await fetchProduct(id) };
  });

  effect(() => {
    if (list.loading() || list.error()) return;
    const loaded = list();
    if (loaded === undefined) return;
    const id = untrackedId();
    if (id !== null && !loaded.some((p) => p.id === id)) selectedId(null);
  });
  function untrackedId(): number | null {
    return selectedId();
  }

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
          html`
            ${when(rows().length === 0, html`<p>no products</p>`)}
            <ul>
              ${repeat(
                rows(),
                (p) => html`
                  <li data-testid="product" aria-current=${selectedId() === p.id ? 'true' : null} @click=${selectedId(p.id)}>
                    ${p.title} R${p.price.toFixed(2)}
                  </li>
                `,
                { key: 'id' },
              )}
            </ul>
          `,
          {
            failed: html`
              <p>list error: ${list.error()?.message}</p>
              <button data-testid="retry-list" @click=${list.reload()}>Retry</button>
            `,
          },
        ),
      )}
    </div>
    <p data-testid="count">${count()} ${count() === 1 ? 'product' : 'products'}</p>
    <div data-testid="detail">
      ${when(
        selectedId() === null,
        html`<p>select a product</p>`,
        html`
          ${when(
            detail.loading(),
            html`<p>loading #${selectedId()}</p>`,
            when(
              detail,
              (d) =>
                when(
                  d.found,
                  (p) => html`<h2>${p.title}</h2><p>R${p.price.toFixed(2)}</p><p>${p.description}</p>`,
                  html`<p>detail error: product #${selectedId()} not found</p>`,
                ),
              { failed: html`<p>detail error: ${detail.error()?.message}</p>` },
            ),
          )}
          <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>
        `,
      )}
    </div>
  `;
});
