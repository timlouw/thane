import { defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, failure, lines, refresh, save, total } from './cart.store.js';

const price = (amount: number) => `R${amount.toFixed(2)}`;

export const App = defineComponent(
  () => html`
    <main>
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
                { key: 'id' },
              )}
            </ul>
            ${when(lines().length === 0, html`<p>cart is empty</p>`)}
          `,
          {
            loading: html`<p>loading cart</p>`,
            failed: html`
              <p>cart error: ${cart.error()?.message}</p>
              <button data-testid="retry-cart" @click=${cart.reload()}>Retry</button>
            `,
          },
        )}
      </div>
      <p data-testid="status">${save.pending() ? 'saving' : failure()}</p>
      <p data-testid="total">Total: ${price(total())}</p>
      <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
      <button data-testid="refresh" @click=${refresh()}>Refresh</button>
    </main>
  `,
);
