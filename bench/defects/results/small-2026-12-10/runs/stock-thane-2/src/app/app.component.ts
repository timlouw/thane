import { defineComponent, html, repeat, when } from 'thane';
import {
  closePanel,
  low,
  paused,
  picked,
  pick,
  productsError,
  products,
  stockText,

  togglePause,
  updateText,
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
                (product) => html`<li data-testid="product" @click=${() => pick(product)}>${product.title}</li>`,
                { key: 'id' },
              )}
            </ul>
          `,
          {
            loading: html`<p>loading products</p>`,
            failed: html`
              <div>
                <p>products error: ${productsError()}</p>
                <button data-testid="retry-products" @click=${products.reload()}>Retry</button>
              </div>
            `,
          },
        )}
      </section>
      <section data-testid="panel">
        ${when(
          picked(),
          (product) => html`
            <div>
              <h2>watching ${product.title}</h2>
              <p data-testid="stock">${stockText()}</p>
              <p data-testid="updates">${updateText()}</p>
              ${when(low(), html`<span data-testid="badge">low stock</span>`)}
              <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
              <button data-testid="close" @click=${closePanel}>Close</button>
            </div>
          `,
          html`<p>pick a product</p>`,
        )}
      </section>
    </main>
  `,
);
