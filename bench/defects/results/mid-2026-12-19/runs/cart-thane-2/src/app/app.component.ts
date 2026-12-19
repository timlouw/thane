import { defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, status, total } from './cart.store.js';

export const App = defineComponent(
  () => html`
    <button data-testid="refresh" @click=${cart.reload()}>Refresh</button>
    <div data-testid="cart">
      ${when(cart, html`${when(lines().length === 0, html`<p>cart is empty</p>`)}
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
        </ul>`, {
        loading: html`<p>loading cart</p>`,
        failed: html`<p>cart error: ${cart.error()?.message} <button data-testid="retry-cart" @click=${cart.reload()}>Retry</button></p>`,
      })}
    </div>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: R${total().toFixed(2)}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
  `,
);
