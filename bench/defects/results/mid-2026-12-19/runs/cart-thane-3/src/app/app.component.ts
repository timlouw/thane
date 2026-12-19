import { defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, total } from './cart.store.js';

const money = (n: number) => `R${n.toFixed(2)}`;

export const App = defineComponent(() => html`
  <div>
    ${when(cart, html`
      ${when(lines().length === 0, html`<p data-testid="cart">cart is empty</p>`, html`
        <ul data-testid="cart">
          ${repeat(lines(), (line) => html`
            <li>
              <span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span>
              <button data-testid="more" @click=${change(line.id, line.quantity + 1)}>more</button>
              <button data-testid="less" @click=${change(line.id, line.quantity - 1)}>less</button>
            </li>
          `, { key: 'id' })}
        </ul>
      `)}
    `, {
      loading: html`<p data-testid="cart">loading cart</p>`,
      failed: html`<p data-testid="cart">cart error: ${cart.error()?.message}
        <button data-testid="retry-cart" @click=${cart.reload()}>retry</button></p>`,
    })}
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
    <p data-testid="status">${change.pending() ? 'saving' : change.error() ? `could not save: ${change.error()?.message}` : cart() && cart.error() ? `could not refresh: ${cart.error()?.message}` : ""}</p>
    <p data-testid="total">Total: ${money(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
  </div>
`);
