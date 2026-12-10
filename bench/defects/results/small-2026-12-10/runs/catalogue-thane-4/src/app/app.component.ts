import { defineComponent, html, repeat, when } from 'thane';
import {
  category,
  countText,
  detailLoad,
  detailText,
  listError,
  listLoadingText,
  listRows,
  price,
  products,
  selected,
  shownProduct,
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
    <p data-testid="count">${countText()}</p>
    <div data-testid="list">
      ${when(listLoadingText(), (text) => html`<p>${text}</p>`)}
      ${when(listError(), (message) => html`<p>${message}</p>`)}
      ${when(
        listRows(),
        (rows) =>
          html`<ul>
            ${repeat(
              rows,
              (product) => html`
                <li
                  data-testid="product"
                  aria-current=${selected() === product.id ? 'true' : 'false'}
                  @click=${selected(product.id)}
                >
                  ${product.title} ${price(product.price)}
                </li>
              `,
              { key: 'id', empty: html`<li>no products</li>` },
            )}
          </ul>`,
      )}
    </div>
    ${when(listError(), html`<button data-testid="retry-list" @click=${products.reload()}>Retry</button>`)}
    <section data-testid="detail">
      ${when(detailText(), (text) => html`<p>${text}</p>`)}
      ${when(
        shownProduct(),
        (product) => html`
          <h2>${product.title}</h2>
          <p>${price(product.price)}</p>
          <p>${product.description}</p>
        `,
      )}
    </section>
    ${when(selected(), html`<button data-testid="retry-detail" @click=${detailLoad.reload()}>Retry</button>`)}
  `,
);
