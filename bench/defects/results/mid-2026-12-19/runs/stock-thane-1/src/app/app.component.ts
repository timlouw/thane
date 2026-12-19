import { defineComponent, html, repeat, when } from 'thane';
import { close, low, paused, pick, picked, products, stockText, togglePause, updatesText } from './stock.store.js';

export const App = defineComponent(() => html`
  <div data-testid="products">
    ${when(products, (list) => html`
      ${repeat(
        list(),
        (product) => html`<div data-testid="product" @click=${pick(product)}>${product.title}</div>`,
        { key: 'id' },
      )}
    `, {
      loading: html`<p>loading products</p>`,
      failed: html`<p>products error: ${products.error()?.message} <button data-testid="retry-products" @click=${products.reload()}>retry</button></p>`,
    })}
  </div>
  <div data-testid="panel">
    ${when(picked() !== undefined, html`
      <p>watching ${picked()?.title}</p>
      <p data-testid="stock">${stockText()}</p>
      <p data-testid="updates">${updatesText()}</p>
      ${when(low(), html`<span data-testid="badge">low stock</span>`)}
      <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
      <button data-testid="close" @click=${close}>close</button>
    `, html`<p>pick a product</p>`)}
  </div>
`);
