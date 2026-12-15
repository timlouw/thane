import { defineComponent, html, repeat, when } from 'thane';
import { change, count, firstError, firstLoading, lineText, lines, loadedOnce, refresh, retry, saveFailed, status, total } from './cart.store.js';

export const App = defineComponent(() => ({
  template: html`
    <div data-testid="cart">
      ${when(firstLoading(), html`<p>loading cart</p>`)}
      ${when(firstError(), (message) => html`<p>cart error: ${message}</p><button data-testid="retry-cart" @click=${retry}>Retry</button>`)}
      ${when(loadedOnce() && lines().length === 0, html`<p>cart is empty</p>`)}
      <ul>
        ${repeat(
          lines(),
          (line) => html`
            <li>
              <span data-testid="line">${lineText(line.title, line.quantity, line.price)}</span>
              <button data-testid="more" @click=${change(line.id, line.quantity + 1)}>+</button>
              <button data-testid="less" @click=${change(line.id, line.quantity - 1)}>-</button>
            </li>
          `,
          { key: 'id' },
        )}
      </ul>
    </div>
    <button data-testid="refresh" @click=${refresh}>Refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">${total()}</p>
    <p data-testid="count">${count()}</p>
    ${when(saveFailed(), html`<span hidden></span>`)}
  `,
}));
