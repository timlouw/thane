import { css, defineComponent, effect, html, repeat, when } from 'thane';
import {
  category,
  countText,
  detail,
  detailErrorText,
  detailLoadingText,
  detailProduct,
  detailSelectText,
  list,
  listErrorText,
  listLoadingText,
  money,
  noProducts,
  rows,
  selectedId,
} from './catalogue.store.js';

export const App = defineComponent(() => {
  // A selection the list no longer has is cleared, once the list has answered
  effect(() => {
    const products = list.loading() || list.error() ? undefined : list();
    const id = selectedId();
    if (products && id !== null && !products.some((product) => product.id === id)) selectedId(null);
  });

  return {
    template: html`
      <h1>Products</h1>
      <nav>
        <button data-testid="category-all" class:active=${category() === 'all'} @click=${category('all')}>All</button>
        <button data-testid="category-mugs" class:active=${category() === 'mugs'} @click=${category('mugs')}>Mugs</button>
        <button data-testid="category-shirts" class:active=${category() === 'shirts'} @click=${category('shirts')}>
          Shirts
        </button>
      </nav>
      <section data-testid="list">
        ${when(listLoadingText(), (text) => html`<p>${text}</p>`)}
        ${when(
          listErrorText(),
          (text) => html`<p>${text}</p><button data-testid="retry-list" @click=${list.reload()}>Retry</button>`,
        )}
        ${when(noProducts(), html`<p>no products</p>`)}
        <ul>
          ${repeat(
            rows(),
            (product) => html`<li
              data-testid="product"
              aria-current=${selectedId() === product.id ? 'true' : 'false'}
              @click=${selectedId(product.id)}
            >${product.title} ${money(product.price)}</li>`,
            { key: 'id' },
          )}
        </ul>
      </section>
      <p data-testid="count">${countText()}</p>
      <section data-testid="detail">
        ${when(detailSelectText(), html`<p>select a product</p>`)}
        ${when(detailLoadingText(), (text) => html`<p>${text}</p>`)}
        ${when(
          detailProduct(),
          (product) => html`<h2>${product.title}</h2><p>${money(product.price)}</p><p>${product.description}</p>`,
        )}
        ${when(detailErrorText(), (text) => html`<p>${text}</p>`)}
        ${when(selectedId() !== null, html`<button data-testid="retry-detail" @click=${detail.reload()}>Retry</button>`)}
      </section>
    `,
    styles: css`
      .active {
        font-weight: bold;
      }
    `,
  };
});
