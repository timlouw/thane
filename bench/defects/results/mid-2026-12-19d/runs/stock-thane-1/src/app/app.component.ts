import { defineComponent, html, repeat, when } from 'thane';
import { close, paused, pick, picked, products, stock, togglePause, updates } from './stock.store.js';

export const App = defineComponent(
  () => html`
    <div data-testid="products">
      ${when(
        products.loading(),
        html`<p>loading products</p>`,
        when(products, (list) => html`<ul>${repeat(list, (p) => html`<li data-testid="product" @click=${pick(p)}>${p.title}</li>`, { key: 'id' })}</ul>`, {
          failed: html`<p>products error: ${products.error()?.message}</p><button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
        }),
      )}
    </div>
    <div data-testid="panel">
      ${when(
        picked(),
        (p) => html`
          <p>watching ${p.title}</p>
          <p data-testid="stock">${stock() === undefined ? 'stock: …' : stock() === 0 ? 'stock: sold out' : `stock: ${stock()}`}</p>
          <p data-testid="updates">${updates() === 1 ? '1 update' : `${updates()} updates`}</p>
          ${when(stock() !== undefined && stock()! >= 1 && stock()! <= 3, html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${close}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `,
);
