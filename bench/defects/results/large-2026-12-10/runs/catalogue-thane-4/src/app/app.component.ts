import { defineComponent, html, repeat, when } from 'thane';
import {
  category,
  chooseCategory,
  countText,
  detailLoading,
  listLoading,
  detail,
  errorMessage,
  price,
  products,
  retryDetail,
  retryList,
  select,
  selectedId,
  shownRows,
} from './catalogue.store.js';

export const App = defineComponent(() => ({
  template: html`
    <nav>
      <button data-testid="category-all" aria-pressed=${category() === 'all' ? 'true' : 'false'} @click=${chooseCategory('all')}>
        All
      </button>
      <button data-testid="category-mugs" aria-pressed=${category() === 'mugs' ? 'true' : 'false'} @click=${chooseCategory('mugs')}>
        Mugs
      </button>
      <button
        data-testid="category-shirts"
        aria-pressed=${category() === 'shirts' ? 'true' : 'false'}
        @click=${chooseCategory('shirts')}
      >
        Shirts
      </button>
    </nav>
    <p data-testid="count">${countText()}</p>
    <section data-testid="list">
      ${when(
        listLoading(),
        html`<p>loading ${category()}</p>`,
        html`
          ${when(
            products.error(),
            (error) => html`
              <p>list error: ${errorMessage(error)}</p>
              <button data-testid="retry-list" @click=${retryList}>Retry</button>
            `,
            html`
              ${when(
                shownRows().length > 0,
                html`
                  <ul>
                    ${repeat(
                      shownRows(),
                      (product) => html`
                        <li
                          data-testid="product"
                          aria-current=${selectedId() === product.id ? 'true' : 'false'}
                          @click=${select(product.id)}
                        >
                          ${product.title} ${price(product.price)}
                        </li>
                      `,
                      { key: 'id' },
                    )}
                  </ul>
                `,
                html`<p>no products</p>`,
              )}
            `,
          )}
        `,
      )}
    </section>
    <section data-testid="detail">
      ${when(
        selectedId() !== null,
        html`
          ${when(
            detailLoading(),
            html`<p>loading #${selectedId()}</p>`,
            html`
              ${when(
                detail.error(),
                (error) => html`<p>detail error: ${errorMessage(error)}</p>`,
                html`
                  ${when(
                    detail(),
                    (product) => html`
                      <h2>${product.title}</h2>
                      <p>${price(product.price)}</p>
                      <p>${product.description}</p>
                    `,
                    html`<p>detail error: product #${selectedId()} not found</p>`,
                  )}
                `,
              )}
            `,
          )}
          <button data-testid="retry-detail" @click=${retryDetail}>Retry</button>
        `,
        html`<p>select a product</p>`,
      )}
    </section>
  `,
}));
