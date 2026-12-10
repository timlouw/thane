import { defineComponent, html, repeat, when } from 'thane';
import {
  close,
  lowStock,
  paused,
  pick,
  products,
  productsError,
  selected,
  stockText,
  title,
  togglePause,
  updatesText,
} from './stock.store.js';

export const App = defineComponent(
  () => html`
    <section data-testid="products">
      ${when(
        products,
        (list) => html`
          <ul>
            ${repeat(
              list(),
              (product) => html`<li data-testid="product" @click=${pick(product)}>${product.title}</li>`,
              { key: 'id' },
            )}
          </ul>
        `,
        {
          loading: html`<p>loading products</p>`,
          failed: html`
            <div>
              <p>products error: ${productsError()}</p>
              <button data-testid="retry-products" @click=${products.reload()}>retry</button>
            </div>
          `,
        },
      )}
    </section>
    <section data-testid="panel">
      ${when(
        selected(),
        html`
          <div>
            <p>watching ${title()}</p>
            <p data-testid="stock">stock: ${stockText()}</p>
            <p data-testid="updates">${updatesText()}</p>
            ${when(lowStock(), html`<span data-testid="badge">low stock</span>`)}
            <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
            <button data-testid="close" @click=${close}>close</button>
          </div>
        `,
        html`<p>pick a product</p>`,
      )}
    </section>
  `,
);
