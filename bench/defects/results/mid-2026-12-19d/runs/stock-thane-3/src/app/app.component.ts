import { defineComponent, html, repeat, when } from 'thane';
import { close, paused, pick, pickedId, pickedTitle, products, stock, togglePause, updates } from './stock.store.js';

export const App = defineComponent(() => {
  return html`
    <div data-testid="products">
      ${when(products, (list) => html`${repeat(list, (p) => html`<div data-testid="product" @click=${pick(p.id, p.title)}>${p.title}</div>`, { key: 'id' })}`, {
        loading: html`<p>loading products</p>`,
        failed: html`<p>products error: ${products.error()?.message}</p><button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
      })}
    </div>
    <div data-testid="panel">
      ${when(pickedId() !== null, html`
        <p>watching ${pickedTitle()}</p>
        <p data-testid="stock">${stock() === null ? 'stock: …' : stock() === 0 ? 'stock: sold out' : 'stock: ' + stock()}</p>
        <p data-testid="updates">${updates()} ${updates() === 1 ? 'update' : 'updates'}</p>
        ${when(stock() !== null && stock()! >= 1 && stock()! <= 3, html`<span data-testid="badge">low stock</span>`)}
        <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
        <button data-testid="close" @click=${close}>close</button>
      `, html`<p>pick a product</p>`)}
    </div>
  `;
});
