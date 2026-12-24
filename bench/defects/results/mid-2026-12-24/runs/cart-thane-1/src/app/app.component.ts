import { css, defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, failure, lines, refresh, saving, total } from './cart.store.js';

const price = (amount: number) => `R${amount.toFixed(2)}`;

export const App = defineComponent(() => ({
  template: html`
    <h1>Cart</h1>
    ${when(change.error() ?? refresh.error(), (error) => html`<p>${error.message}</p>`)}
    <button data-testid="refresh" @click=${refresh()}>Refresh</button>
    <p data-testid="status">${saving() > 0 ? 'saving' : failure()}</p>
    <div data-testid="cart">
      ${when(
        cart,
        html`
          <ul>
            ${repeat(
              lines(),
              (line) => html`
                <li>
                  <span data-testid="line">${line.title} x${line.quantity} ${price(line.price * line.quantity)}</span>
                  <button data-testid="more" @click=${change(line.id, 1)}>+</button>
                  <button data-testid="less" @click=${change(line.id, -1)}>-</button>
                </li>
              `,
              { key: 'id', empty: html`<li>cart is empty</li>` },
            )}
          </ul>
        `,
        {
          loading: html`<p>loading cart</p>`,
          failed: html`
            <div>
              <p>cart error: ${cart.error()?.message}</p>
              <button data-testid="retry-cart" @click=${cart.reload()}>Retry</button>
            </div>
          `,
        },
      )}
    </div>
    <p data-testid="total">Total: ${price(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
  `,
  styles: css`
    :host {
      display: block;
    }
  `,
}));
