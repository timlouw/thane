import { defineComponent, html, repeat, when } from 'thane';
import {
  category,
  countText,
  detail,
  detailMessage,
  listEmpty,
  listErrorText,
  listFailed,
  money,
  products,
  rows,
  selected,
  shownDetail,
} from './catalogue.store.js';

export const App = defineComponent(
  () => html`
    <main>
      <nav>
        <button data-testid="category-all" class:active=${category() === 'all'} @click=${category('all')}>All</button>
        <button data-testid="category-mugs" class:active=${category() === 'mugs'} @click=${category('mugs')}>Mugs</button>
        <button data-testid="category-shirts" class:active=${category() === 'shirts'} @click=${category('shirts')}>
          Shirts
        </button>
      </nav>
      <div data-testid="list">
        ${when(products.loading(), html`<p>loading ${category()}</p>`)}
        ${when(
          listFailed(),
          html`<p>list error: ${listErrorText()}</p>
            <button data-testid="retry-list" @click=${products.reload()}>Retry</button>`,
        )}
        ${when(listEmpty(), html`<p>no products</p>`)}
        <ul>
          ${repeat(
            rows(),
            (product) => html`<li
              data-testid="product"
              aria-current=${selected() === product.id ? 'true' : null}
              @click=${selected(product.id)}
            >
              ${product.title} ${money(product.price)}
            </li>`,
            { key: 'id' },
          )}
        </ul>
      </div>
      <p data-testid="count">${countText()}</p>
      <aside data-testid="detail">
        <p>${detailMessage()}</p>
        ${when(
          shownDetail(),
          (product) => html`<h2>${product.title}</h2>
            <p>${money(product.price)}</p>
            <p>${product.description}</p>`,
        )}
        ${when(
          selected() !== null,
          html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`,
        )}
      </aside>
    </main>
  `,
);
