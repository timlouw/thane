import { defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, status, total } from './cart.store.js';

export const App = defineComponent(() => {
  const empty = html`<p>cart is empty</p>`;
  return html`
    <div data-testid="cart">
      ${when(
        cart() === undefined,
        html`${when(
          cart.error(),
          (error) => html`<p>cart error: ${error.message}</p><button data-testid="retry-cart" @click=${cart.reload()}>retry</button>`,
          html`<p>loading cart</p>`,
        )}`,
        html`${when(
          lines().length === 0,
          empty,
          html`<ul>${repeat(
            lines(),
            (line) => html`<li><span data-testid="line">${line.title} x${line.quantity} R${(Math.round(line.price * 100) * line.quantity / 100).toFixed(2)}</span><button data-testid="more" @click=${change(line.id, line.quantity + 1)}>more</button><button data-testid="less" @click=${change(line.id, line.quantity - 1)}>less</button></li>`,
            { key: 'id' },
          )}</ul>`,
        )}`,
      )}
    </div>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">${total()}</p>
    <p data-testid="count">${count()}</p>
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
  `;
});
