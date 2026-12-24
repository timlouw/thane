import { defineComponent, html, repeat, when } from 'thane';
import { cart, count, lines, refresh, save, status, total } from './cart.store.js';

const price = (amount: number) => `R${amount.toFixed(2)}`;

export const App = defineComponent(
  () => html`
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
                  <button data-testid="more" @click=${save(line.id, line.quantity + 1)}>more</button>
                  <button data-testid="less" @click=${save(line.id, line.quantity - 1)}>less</button>
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
          ${when(lines().length === 0, html`<p>cart is empty</p>`)}
        `,
        {
          loading: html`<p>loading cart</p>`,
          failed: html`
            <p>cart error: ${cart.error()?.message}</p>
            <button data-testid="retry-cart" @click=${cart.reload()}>retry</button>
          `,
        },
      )}
    </div>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: ${price(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
    <button data-testid="refresh" @click=${refresh}>refresh</button>
  `,
);
