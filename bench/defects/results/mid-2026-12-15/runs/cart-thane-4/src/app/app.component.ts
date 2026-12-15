import { defineComponent, html, repeat, when } from 'thane';
import { cartLoadError, cartPhase, change, countText, lineIds, lineText, load, statusText, totalText } from './cart.store.js';

export const App = defineComponent(() => ({
  onMount: () => load(),
  template: html`
    <h1>Cart</h1>
    <div data-testid="cart">
      ${when(cartPhase() === 'loading', html`<p>loading cart</p>`)}
      ${when(
        cartPhase() === 'error',
        html`<p>cart error: ${cartLoadError()}</p><button data-testid="retry-cart" @click=${load()}>Retry</button>`,
      )}
      ${when(
        cartPhase() === 'ready',
        html`
          ${when(lineIds().length === 0, html`<p>cart is empty</p>`)}
          <ul>
            ${repeat(
              lineIds(),
              (id) => html`<li><span data-testid="line">${lineText(id)}</span><button data-testid="more" @click=${change(id, 1)}>+</button><button data-testid="less" @click=${change(id, -1)}>-</button></li>`,
              { key: (id) => id },
            )}
          </ul>
        `,
      )}
    </div>
    <p data-testid="status">${statusText()}</p>
    <p data-testid="total">${totalText()}</p>
    <p data-testid="count">${countText()}</p>
    <button data-testid="refresh" @click=${load()}>Refresh</button>
  `,
}));
