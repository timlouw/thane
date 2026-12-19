import { defineComponent, html, repeat, when } from 'thane';
import { close, low, paused, pick, products, selected, stockText, togglePause, updatesText } from './stock.store.js';

export const App = defineComponent(() => {
  return html`
    <div data-testid="products">
      ${when(
        products.loading(),
        html`<p>loading products</p>`,
        when(products, (list) => html`
          <ul>
            ${repeat(
              list(),
              (p) => html`<li data-testid="product" @click=${pick(p.id)}>${p.title}</li>`,
              { key: 'id' },
            )}
          </ul>
        `, {
          failed: html`<p>products error: ${products.error()?.message}</p>
            <button data-testid="retry-products" @click=${products.reload()}>retry</button>`,
        }),
      )}
    </div>
    <div data-testid="panel">
      ${when(
        selected(),
        (p) => html`
          <p>watching ${p.title}</p>
          <p data-testid="stock">stock: ${stockText()}</p>
          <p data-testid="updates">${updatesText()}</p>
          ${when(low(), html`<span data-testid="badge">low stock</span>`)}
          <button data-testid="pause" @click=${togglePause}>${paused() ? 'resume' : 'pause'}</button>
          <button data-testid="close" @click=${close}>close</button>
        `,
        html`<p>pick a product</p>`,
      )}
    </div>
  `;
});
