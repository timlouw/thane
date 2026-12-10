import { defineComponent, html, repeat, when } from 'thane';
import { close, failure, lowStock, paused, pick, picked, products, stockText, togglePause, updatesText } from './stock.store.js';

export const App = defineComponent(
  () => html`
    <main>
      <section>
        <h1>Products</h1>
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
            loading: html`<p data-testid="products">loading products</p>`,
            failed: html`
              <div>
                <p data-testid="products">products error: ${failure()}</p>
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
            <h2>watching ${product.title}</h2>
            <p data-testid="stock">${stockText()}</p>
            <p data-testid="updates">${updatesText()}</p>
            ${when(lowStock(), html`<b data-testid="badge">low stock</b>`)}
            <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
            <button data-testid="close" @click=${close}>close</button>
          `,
          html`<p>pick a product</p>`,
        )}
      </section>
    </main>
  `,
);
