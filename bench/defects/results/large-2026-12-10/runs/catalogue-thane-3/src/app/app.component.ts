import { css, defineComponent, html, repeat, when } from 'thane';
import {
  category,
  countText,
  detail,
  message,
  price,
  products,
  rows,
  selectedId,
} from './catalogue.store.js';

export const App = defineComponent(() => ({
  template: html`
    <main>
      <nav>
        <button data-testid="category-all" aria-pressed=${category() === 'all' ? 'true' : 'false'} @click=${category('all')}>All</button>
        <button data-testid="category-mugs" aria-pressed=${category() === 'mugs' ? 'true' : 'false'} @click=${category('mugs')}>Mugs</button>
        <button data-testid="category-shirts" aria-pressed=${category() === 'shirts' ? 'true' : 'false'} @click=${category('shirts')}>Shirts</button>
      </nav>
      <p data-testid="count">${countText()}</p>
      <section data-testid="list">
        ${when(
          products.error() !== undefined,
          html`<div>
            <p>list error: ${message(products.error())}</p>
            <button data-testid="retry-list" @click=${products.reload()}>Retry</button>
          </div>`,
          html`${when(
            products.loading(),
            html`<p>loading ${category()}</p>`,
            html`<ul>
              ${repeat(
                rows(),
                (product) => html`
                  <li
                    data-testid="product"
                    aria-current=${selectedId() === product.id ? 'true' : 'false'}
                    @click=${selectedId(product.id)}
                  >
                    ${product.title} ${price(product.price)}
                  </li>
                `,
                { key: 'id', empty: html`<li>no products</li>` },
              )}
            </ul>`,
          )}`,
        )}
      </section>
      <section data-testid="detail">
        ${when(
          selectedId() === null,
          html`<p>select a product</p>`,
          html`<div>
            ${when(
              detail.error() !== undefined,
              html`<p>detail error: ${message(detail.error())}</p>`,
              html`${when(
                detail.loading(),
                html`<p>loading #${selectedId()}</p>`,
                html`${when(
                  detail(),
                  (found) => html`<article>
                    <h2>${found.title}</h2>
                    <p>${price(found.price)}</p>
                    <p>${found.description}</p>
                  </article>`,
                  html`<p>detail error: product #${selectedId()} not found</p>`,
                )}`,
              )}`,
            )}
            <button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>
          </div>`,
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
  `,
}));
