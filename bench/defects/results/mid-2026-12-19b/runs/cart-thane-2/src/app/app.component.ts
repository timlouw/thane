import { defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, status, total } from './cart.store.js';

export const App = defineComponent(() => {
  return html`
    <div data-testid="cart">
      ${when(
        cart() !== undefined,
        html`
          <ul>
            ${repeat(
              lines(),
              (line) => html`
                <li>
                  <span data-testid="line">${line.title} x${line.quantity} R${(line.price * line.quantity).toFixed(2)}</span>
                  <button data-testid="more" @click=${change(line.id, line.quantity + 1)}>more</button>
                  <button data-testid="less" @click=${change(line.id, line.quantity - 1)}>less</button>
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
          ${when(lines().length === 0, html`<p>cart is empty</p>`)}
        `,
        html`<p>${cart.error() ? `cart error: ${cart.error()?.message}` : 'loading cart'}</p>`,
      )}
    </div>
    ${when(cart() === undefined && cart.error(), html`<button data-testid="retry-cart" @click=${cart.reload()}>retry</button>`)}
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: R${total().toFixed(2)}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
  `;
});
