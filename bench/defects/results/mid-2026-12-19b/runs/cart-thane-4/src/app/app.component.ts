import { defineComponent, html, repeat, when } from 'thane';
import { cart, count, lines, save, status, total } from './cart.store.js';

export const App = defineComponent(() => ({
  template: html`
    <div data-testid="cart">
      ${when(
        lines().length > 0,
        html`
          <ul>
            ${repeat(
              lines(),
              (line) => html`
                <li>
                  <span data-testid="line">${line.title} x${line.quantity} R${(line.price * line.quantity).toFixed(2)}</span>
                  <button data-testid="more" @click=${save(line.id, line.quantity + 1)}>more</button>
                  <button data-testid="less" @click=${save(line.id, line.quantity - 1)}>less</button>
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
        `,
        when(
          cart() === undefined,
          when(
            cart.loading(),
            html`<p>loading cart</p>`,
            html`<p>cart error: ${cart.error()?.message}</p>
              <button data-testid="retry-cart" @click=${cart.reload()}>retry</button>`,
          ),
          html`<p>cart is empty</p>`,
        ),
      )}
    </div>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">${total()}</p>
    <p data-testid="count">${count()}</p>
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
  `,
}));
