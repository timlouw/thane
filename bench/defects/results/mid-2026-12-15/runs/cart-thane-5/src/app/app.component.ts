import { defineComponent, html, repeat, when } from 'thane';
import { count, less, lines, loadError, money, more, phase, refresh, status, total } from './cart.store.js';

refresh();

export const App = defineComponent(() => {
  return html`
    <div data-testid="cart">
      ${when(phase() === 'loading', html`<p>loading cart</p>`)}
      ${when(
        phase() === 'error',
        html`<p>cart error: ${loadError()}</p>
          <button data-testid="retry-cart" @click=${refresh}>Retry</button>`,
      )}
      ${when(
        phase() === 'ready' && lines().length === 0,
        html`<p>cart is empty</p>`,
      )}
      <ul>
        ${repeat(
          lines(),
          (line) => html`<li>
            <span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span>
            <button data-testid="more" @click=${more(line.id)}>+</button>
            <button data-testid="less" @click=${less(line.id)}>-</button>
          </li>`,
          { key: 'id' },
        )}
      </ul>
    </div>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: ${money(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
    <button data-testid="refresh" @click=${refresh}>Refresh</button>
  `;
});
