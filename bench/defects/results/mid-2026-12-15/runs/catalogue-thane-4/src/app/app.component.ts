import { defineComponent, html, repeat, when } from 'thane';
import { category, count, detail, list, message, money, rows, selected } from './store.js';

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
      html`${when(
        list.error(),
        html`<p>list error: ${message(list.error())}</p><button data-testid="retry-list" @click=${list.reload()}>Retry</button>`,
        html`${when(rows().length === 0, html`<p>no products</p>`)}`,
      )}`,
    )}
    <ul>
      ${repeat(
        rows(),
        (p) => html`<li data-testid="product" aria-current=${selected() === p.id ? 'true' : 'false'} @click=${selected(p.id)}>${p.title} ${money(p.price)}</li>`,
        { key: 'id' },
      )}
    </ul>
  </div>
  <p data-testid="count">${count()}</p>
  <div data-testid="detail">
    ${when(
      selected() === null,
      html`<p>select a product</p>`,
      html`${when(
        detail.loading(),
        html`<p>loading #${selected()}</p>`,
        html`${when(
          detail.error(),
          html`<p>detail error: ${message(detail.error())}</p>`,
          html`${when(
            detail(),
            (d) => html`<h2>${d.title}</h2><p>${money(d.price)}</p><p>${d.description}</p>`,
            html`<p>detail error: product #${selected()} not found</p>`,
          )}`,
        )}`,
      )}
      <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
    )}
  </div>
`);
