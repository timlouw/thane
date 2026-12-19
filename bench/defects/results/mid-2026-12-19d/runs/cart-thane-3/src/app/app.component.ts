import { defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, refresh, status, total } from './cart.store.js';

const money = (value: number) => `R${value.toFixed(2)}`;

export const App = defineComponent(() => {
  const empty = html`<li>cart is empty</li>`;
  return html`
    <div data-testid="cart">
      ${when(
        cart(),
        html`<ul>
          ${repeat(
            lines(),
            (line) => html`<li>
              <span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span>
              <button data-testid="more" @click=${change(line.id, line.quantity + 1)}>more</button>
              <button data-testid="less" @click=${change(line.id, line.quantity - 1)}>less</button>
            </li>`,
            { key: 'id', empty },
          )}
        </ul>`,
        when(
          cart.error(),
          html`<p>cart error: ${cart.error()?.message}</p>
            <button data-testid="retry-cart" @click=${refresh}>retry</button>`,
          html`<p>loading cart</p>`,
        ),
      )}
    </div>
    <button data-testid="refresh" @click=${refresh}>refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: ${money(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
  `;
});
