import { computed, defineComponent, html, repeat, when } from 'thane';
import { cart, lines, refresh, status, step } from './cart.store.js';

const money = (amount: number) => `R${amount.toFixed(2)}`;

export const App = defineComponent(() => {
  const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
  const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

  return html`
    <button data-testid="refresh" @click=${refresh()}>Refresh</button>
    <div data-testid="cart">
      ${when(
        cart,
        html`
          <div>
            ${when(
              lines().length === 0,
              html`<p>cart is empty</p>`,
              html`
                <ul>
                  ${repeat(
                    lines(),
                    (line) => html`
                      <li>
                        <span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span>
                        <button data-testid="more" @click=${step(line.id, 1)}>+</button>
                        <button data-testid="less" @click=${step(line.id, -1)}>-</button>
                      </li>
                    `,
                    { key: 'id' },
                  )}
                </ul>
              `,
            )}
          </div>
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
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: ${money(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
  `;
});
