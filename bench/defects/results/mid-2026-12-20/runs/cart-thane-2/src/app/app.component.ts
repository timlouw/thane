import { computed, defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, money, total } from './cart.store.js';

export const App = defineComponent(() => {
  const totalText = computed(() => `Total: ${money(total())}`);
  const countText = computed(() => `${count()} ${count() === 1 ? 'item' : 'items'}`);
  const status = computed(() =>
    change.pending()
      ? 'saving'
      : change.error()
        ? `could not save: ${change.error()?.message}`
        : cart.error() && cart() !== undefined
          ? `could not refresh: ${cart.error()?.message}`
          : '',
  );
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
                  <span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span>
                  <button data-testid="more" @click=${change(line.id, line.quantity + 1)}>+</button>
                  <button data-testid="less" @click=${change(line.id, line.quantity - 1)}>-</button>
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
          ${when(lines().length === 0, empty)}
        `,
        {
          loading: html`<p>loading cart</p>`,
          failed: html`<p>cart error: ${cart.error()?.message}</p>
            <button data-testid="retry-cart" @click=${cart.reload()}>Retry</button>`,
        },
      )}
    </div>
    <button data-testid="refresh" @click=${cart.reload()}>Refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">${totalText()}</p>
    <p data-testid="count">${countText()}</p>
  `;
});
