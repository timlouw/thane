import { defineComponent, html, repeat, when } from 'thane';
import {
  close,
  low,
  pick,
  pickedProduct,
  paused,
  products,
  productsError,
  stockText,
  togglePause,
  updatesText,
} from './stock.store.js';

export const App = defineComponent(
  () => html`
    <main>
      <section data-testid="products">
        ${when(
          products,
          (list) => html`
            <ul>
              ${repeat(
                list(),
                (product) => html`<li data-testid="product" @click=${pick(product.id)}>${product.title}</li>`,
                { key: 'id' },
              )}
            </ul>
          `,
          {
            loading: html`<p>loading products</p>`,
            failed: html`
              <p>products error: ${productsError()}</p>
              <button data-testid="retry-products" @click=${products.reload()}>retry</button>
            `,
          },
        )}
      </section>
      <section data-testid="panel">
        ${when(
          pickedProduct(),
          (product) => html`
            <h2>watching ${product.title}</h2>
            <p data-testid="stock">${stockText()}</p>
            <p data-testid="updates">${updatesText()}</p>
            ${when(low(), html`<b data-testid="badge">low stock</b>`)}
            <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
            <button data-testid="close" @click=${close}>close</button>
          `,
          html`<p>pick a product</p>`,
        )}
      </section>
    </main>
  `,
);
