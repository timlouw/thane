import { defineComponent, html, repeat, when } from 'thane';
import { cartError, change, count, lines, load, loading, money, retry, statusText, total } from './cart.store.js';

export const App = defineComponent(() => {
  return {
    onMount: () => {
      load();
    },
    template: html`
    <div data-testid="cart">
      ${when(
        loading(),
        html`<p>loading cart</p>`,
        when(
          cartError() !== null,
          html`
            <p>cart error: ${cartError()}</p>
            <button data-testid="retry-cart" @click=${retry()}>Retry</button>
          `,
          when(
            lines().length === 0,
            html`<p>cart is empty</p>`,
            html`
              <ul>
                ${repeat(
                  lines(),
                  (line) => html`
                    <li>
                      <span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span>
                      <button data-testid="more" @click=${change(line.id, 1)}>more</button>
                      <button data-testid="less" @click=${change(line.id, -1)}>less</button>
                    </li>
                  `,
                  { key: 'id' },
                )}
              </ul>
            `,
          ),
        ),
      )}
    </div>
    <p data-testid="status">${statusText()}</p>
    <p data-testid="total">${total()}</p>
    <p data-testid="count">${count()}</p>
    <button data-testid="refresh" @click=${load()}>Refresh</button>
  `,
  };
});
