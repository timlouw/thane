import { defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, money, total } from './cart.store.js';

export const App = defineComponent(() => {
  const status = () =>
    change.pending()
      ? 'saving'
      : change.error()
        ? `could not save: ${change.error()!.message}`
        : cart() !== undefined && cart.error()
          ? `could not refresh: ${cart.error()!.message}`
          : '';
  return html`
    <div data-testid="cart">
      ${when(
        cart,
        when(
            lines().length === 0,
            html`<p>cart is empty</p>`,
            html`
              <ul>
                ${repeat(
                  lines(),
                  (line) => html`
                    <li>
                      <span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span>
                      <button data-testid="more" @click=${change(line.id, line.quantity + 1)}>more</button>
                      <button data-testid="less" @click=${change(line.id, line.quantity - 1)}>less</button>
                    </li>
                  `,
                  { key: 'id' },
                )}
              </ul>
            `,
          ),
        {
          loading: html`<p>loading cart</p>`,
          failed: html`<p>cart error: ${cart.error()?.message}</p>
            <button data-testid="retry-cart" @click=${cart.reload()}>retry</button>`,
        },
      )}
    </div>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: ${money(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
  `;
});
