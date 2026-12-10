import { css, defineComponent, html, repeat, when } from 'thane';
import {
  category,
  choose,
  countText,
  detail,
  messageOf,
  price,
  products,
  rows,
  select,
  selectedId,
} from './catalogue.store.js';

export const App = defineComponent(() => ({
  template: html`
    <main>
      <h1>Products</h1>
      <nav>
        <button data-testid="category-all" class:active=${category() === 'all'} @click=${choose('all')}>All</button>
        <button data-testid="category-mugs" class:active=${category() === 'mugs'} @click=${choose('mugs')}>
          Mugs
        </button>
        <button data-testid="category-shirts" class:active=${category() === 'shirts'} @click=${choose('shirts')}>
          Shirts
        </button>
      </nav>
      <p data-testid="count">${countText()}</p>
      <section data-testid="list">
        ${when(
          products.error() !== undefined,
          html`
            <p>list error: ${messageOf(products.error())}</p>
            <button data-testid="retry-list" @click=${products.reload()}>Retry</button>
          `,
          html`
            ${when(
              products.loading(),
              html`<p>loading ${category()}</p>`,
              html`
                <ul>
                  ${repeat(
                    rows(),
                    (product) => html`
                      <li
                        data-testid="product"
                        aria-current=${selectedId() === product.id ? 'true' : 'false'}
                        @click=${select(product.id)}
                      >
                        ${product.title} ${price(product.price)}
                      </li>
                    `,
                    { key: 'id', empty: html`<li>no products</li>` },
                  )}
                </ul>
              `,
            )}
          `,
        )}
      </section>
      <section data-testid="detail">
        ${when(
          selectedId() === null,
          html`<p>select a product</p>`,
          html`
            ${when(
              detail.error() !== undefined,
              html`<p>detail error: ${messageOf(detail.error())}</p>`,
              html`
                ${when(
                  detail.loading(),
                  html`<p>loading #${selectedId()}</p>`,
                  html`
                    ${when(
                      detail()?.product,
                      (found) => html`
                        <article>
                          <h2>${found.title}</h2>
                          <p>${price(found.price)}</p>
                          <p>${found.description}</p>
                        </article>
                      `,
                      html`<p>detail error: product #${selectedId()} not found</p>`,
                    )}
                  `,
                )}
              `,
            )}
            <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>
          `,
        )}
      </section>
    </main>
  `,
  styles: css`
    li[data-testid='product'] {
      cursor: pointer;
    }
    li[aria-current='true'] {
      font-weight: bold;
    }
    .active {
      text-decoration: underline;
    }
  `,
}));
