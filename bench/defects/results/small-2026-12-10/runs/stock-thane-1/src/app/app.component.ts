import { defineComponent, html, repeat, when } from 'thane';
import {
  close,
  low,
  pick,
  picked,
  productRows,
  productsFailed,
  productsStatus,
  paused,
  products,
  stockText,
  titleOf,
  togglePause,
  updatesText,
} from './stock.store.js';

export const App = defineComponent(() => ({
  template: html`
    <main>
      <p data-testid="products">${productsStatus()}</p>
      ${when(productsFailed(), html`<button data-testid="retry-products" @click=${products.reload()}>retry</button>`)}
      <ul>
        ${repeat(
          productRows(),
          (product) => html`<li data-testid="product" @click=${pick(product.id)}>${product.title}</li>`,
          { key: 'id' },
        )}
      </ul>
      <section data-testid="panel">
        ${when(
          picked(),
          (id) => html`
            <h2>watching ${titleOf(id)}</h2>
            <p data-testid="stock">${stockText()}</p>
            <p data-testid="updates">${updatesText()}</p>
            ${when(low(), html`<b data-testid="badge">low stock</b>`)}
            <button data-testid="pause" @click=${togglePause()}>${paused() ? 'resume' : 'pause'}</button>
            <button data-testid="close" @click=${close()}>close</button>
          `,
          html`<p>pick a product</p>`,
        )}
      </section>
    </main>
  `,
}));
