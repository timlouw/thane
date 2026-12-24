import { defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, refresh, status, total } from './cart.store.js';

const price = (amount: number) => `R${amount.toFixed(2)}`;

export const App = defineComponent(() => {
  const empty = html`<p>cart is empty</p>`;

  return html`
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
                  <button data-testid="more" @click=${change(line.id, 1)}>more</button>
                  <button data-testid="less" @click=${change(line.id, -1)}>less</button>
                </li>
              `,
              { key: 'id', empty },
            )}
          </ul>
        `,
        {
          loading: html`<p>loading cart</p>`,
          failed: html`
            <p>cart error: ${cart.error()?.message}</p>
            <button data-testid="retry-cart" @click=${refresh()}>retry</button>
          `,
        },
      )}
    </div>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: ${price(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
    <button data-testid="refresh" @click=${refresh()}>refresh</button>
  `;
});
