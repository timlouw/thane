import { defineComponent, html, repeat, when } from 'thane';
import { category, countText, detail, list, rows, selectedId } from './catalogue.store.js';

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
        list,
        (items) => html`${when(items.length === 0, html`<p>no products</p>`)}`,
        {
          failed: html`<p>list error: ${list.error()?.message} <button data-testid="retry-list" @click=${list.reload()}>Retry</button></p>`,
        },
      ),
    )}
    ${repeat(
      rows(),
      (p) => html`<div data-testid="product" aria-current=${selectedId() === p.id ? 'true' : null} @click=${selectedId(p.id)}>${p.title} R${p.price.toFixed(2)}</div>`,
      { key: 'id' },
    )}
  </div>
  <p data-testid="count">${countText()}</p>
  <div data-testid="detail">
    ${when(
      selectedId(),
      (id) => html`
        ${when(
          detail.loading(),
          html`<p>loading #${id}</p>`,
          when(
            detail,
            (d) => html`${when(d(), (p) => html`<h2>${p.title}</h2><p>R${p.price.toFixed(2)}</p><p>${p.description}</p>`)}`,
            { failed: html`<p>detail error: ${detail.error()?.message}</p>` },
          ),
        )}
        <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>
      `,
      html`<p>select a product</p>`,
    )}
  </div>
`);
