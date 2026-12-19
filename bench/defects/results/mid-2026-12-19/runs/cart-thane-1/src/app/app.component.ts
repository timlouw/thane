import { defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, money, status, total } from './cart.store.js';

export const App = defineComponent(() => ({
  template: html`
    <div data-testid="cart">
      ${when(
        cart() === undefined && cart.error() === undefined,
        html`<p>loading cart</p>`,
        when(
          cart() === undefined,
          html`<p>cart error: ${cart.error()?.message} <button data-testid="retry-cart" @click=${cart.reload()}>retry</button></p>`,
          when(
            lines().length === 0,
            html`<p>cart is empty</p>`,
            html`<ul>
              ${repeat(
                lines(),
                (line) => html`<li>
                  <span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span>
                  <button data-testid="more" @click=${change(line.id, line.quantity + 1)}>more</button>
                  <button data-testid="less" @click=${change(line.id, line.quantity - 1)}>less</button>
                </li>`,
                { key: 'id' },
              )}
            </ul>`,
          ),
        ),
      )}
    </div>
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">${total()}</p>
    <p data-testid="count">${count()}</p>
  `,
}));
