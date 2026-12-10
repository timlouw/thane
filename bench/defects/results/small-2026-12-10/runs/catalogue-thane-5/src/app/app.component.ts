import { defineComponent, html, repeat, when } from 'thane';
import {
  category,
  count,
  detail,
  detailText,
  listError,
  listState,
  money,
  product,
  products,
  rows,
  selected,
} from './catalogue.store.js';

export const App = defineComponent(
  () => html`
    <nav>
      <button data-testid="category-all" class:active=${category() === 'all'} @click=${category('all')}>All</button>
      <button data-testid="category-mugs" class:active=${category() === 'mugs'} @click=${category('mugs')}>Mugs</button>
      <button data-testid="category-shirts" class:active=${category() === 'shirts'} @click=${category('shirts')}>
        Shirts
      </button>
    </nav>
    <p data-testid="count">${count()} ${count() === 1 ? 'product' : 'products'}</p>
    <div data-testid="list">
      ${when(listState() === 'loading', html`<span>loading ${category()}</span>`)}
      ${when(listState() === 'failed', html`<span>list error: ${listError()}</span>`)}
      ${when(listState() === 'ready' && count() === 0, html`<span>no products</span>`)}
      <ul>
        ${repeat(
          rows(),
          (row) => html`
            <li
              data-testid="product"
              aria-current=${selected() === row.id ? 'true' : 'false'}
              @click=${selected(row.id)}
            >
              ${row.title} ${money(row.price)}
            </li>
          `,
          { key: 'id' },
        )}
      </ul>
    </div>
    ${when(listState() === 'failed', html`<button data-testid="retry-list" @click=${products.reload()}>Retry list</button>`)}
    <div data-testid="detail">
      ${when(
        product(),
        (found) => html`
          <div>
            <h2>${found.title}</h2>
            <p>${money(found.price)}</p>
            <p>${found.description}</p>
          </div>
        `,
      )}
      <span>${detailText()}</span>
    </div>
    ${when(selected() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry detail</button>`)}
  `,
);
