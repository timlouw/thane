import { defineComponent, html, repeat, when } from 'thane';
import { cartLoadError, cartPhase, change, countText, load, refresh, rows, status, totalText } from './cart.store.js';

export const App = defineComponent(() => {
  load();
  return {
    template: html`
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <p data-testid="status">${status()}</p>
      <div data-testid="cart">
        ${when(
          cartPhase() === 'loading',
          html`<p>loading cart</p>`,
          when(
            cartPhase() === 'error',
            html`<p>cart error: ${cartLoadError()} <button data-testid="retry-cart" @click=${load}>Retry</button></p>`,
            when(
              rows().length === 0,
              html`<p>cart is empty</p>`,
              html`<ul>
                ${repeat(
                  rows(),
                  (row) => html`<li>
                    <span data-testid="line">${row.text}</span>
                    <button data-testid="more" @click=${change(row.id, 1)}>+</button>
                    <button data-testid="less" @click=${change(row.id, -1)}>-</button>
                  </li>`,
                  { key: 'id' },
                )}
              </ul>`,
            ),
          ),
        )}
      </div>
      <p data-testid="total">${totalText()}</p>
      <p data-testid="count">${countText()}</p>
    `,
  };
});
