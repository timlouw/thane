import { defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, status, total } from './cart.store.js';

const money = (n: number) => `R${n.toFixed(2)}`;

export const App = defineComponent(() => {
  return html`
    <div data-testid="cart">
      ${when(
        cart.loading() && !cart(),
        html`<p>loading cart</p>`,
        when(
          cart.error() && !cart(),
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
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: ${money(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
    ${when(change.error(), (e) => html`<span hidden>${e.message}</span>`)}
  `;
});
