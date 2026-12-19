import { defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, status, total } from './cart.store.js';

export const App = defineComponent(() => ({
  template: html`
    <div data-testid="cart">
      ${when(
        cart(),
        html`<ul>
          ${repeat(
            lines(),
            (line) => html`<li>
              <span data-testid="line">${line.title} x${line.quantity} R${(line.price * line.quantity).toFixed(2)}</span>
              <button data-testid="more" @click=${change(line.id, line.quantity + 1)}>more</button>
              <button data-testid="less" @click=${change(line.id, line.quantity - 1)}>less</button>
            </li>`,
            { key: 'id', empty: html`<li>cart is empty</li>` },
          )}
        </ul>`,
        when(
          cart.error(),
          html`<p>cart error: ${cart.error()?.message}</p>
            <button data-testid="retry-cart" @click=${cart.reload()}>retry</button>`,
          html`<p>loading cart</p>`,
        ),
      )}
    </div>
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: R${total().toFixed(2)}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
  `,
}));
