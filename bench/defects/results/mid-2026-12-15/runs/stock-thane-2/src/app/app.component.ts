import { defineComponent, html, repeat, when } from 'thane';
import {
  errorMessage,
  close, low, paused, pick, picked, products, stockText, togglePause, updatesText,
} from './stock.store.js';

export const App = defineComponent(() => {
  return html`
    <div data-testid="products">
      ${when(products, (loaded) => html`${repeat(
        loaded(),
        (product) => html`<div data-testid="product" @click=${pick(product)}>${product.title}</div>`,
        { key: 'id' },
      )}`, {
        loading: html`<p>loading products</p>`,
        failed: html`<div><p>products error: ${errorMessage()}</p><button data-testid="retry-products" @click=${products.reload()}>retry</button></div>`,
      })}
    </div>
    <div data-testid="panel">
      ${when(picked(), (product) => html`<div>
        <p>watching ${product.title}</p>
        <p data-testid="stock">${stockText()}</p>
        <p data-testid="updates">${updatesText()}</p>
        ${when(low(), html`<span data-testid="badge">low stock</span>`)}
        <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
        <button data-testid="close" @click=${close}>close</button>
      </div>`, html`<p>pick a product</p>`)}
    </div>
  `;
});
