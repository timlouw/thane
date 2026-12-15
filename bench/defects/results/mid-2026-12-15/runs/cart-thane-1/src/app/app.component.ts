import { defineComponent, html, repeat, when } from 'thane';
import { change, countText, errorText, lines, load, money, refresh, state, statusText, totalText } from './cart.store.js';

export const App = defineComponent(() => html`
  <main>
    <div data-testid="cart">
      ${when(state() === 'loading', html`<p>loading cart</p>`)}
      ${when(state() === 'error', html`<p>cart error: ${errorText()}</p>`)}
      ${when(state() === 'ready' && lines().length === 0, html`<p>cart is empty</p>`)}
      <ul>
        ${repeat(
          lines(),
          (line) => html`
            <li>
              <span data-testid="line">${line.title} x${line.quantity} ${money(line)}</span>
              <button data-testid="more" @click=${change(line.id, 1)}>+</button>
              <button data-testid="less" @click=${change(line.id, -1)}>-</button>
            </li>
          `,
          { key: 'id' },
        )}
      </ul>
    </div>
    ${when(state() === 'error', html`<button data-testid="retry-cart" @click=${load}>Retry</button>`)}
    <button data-testid="refresh" @click=${refresh}>Refresh</button>
    <p data-testid="status">${statusText()}</p>
    <p data-testid="total">${totalText()}</p>
    <p data-testid="count">${countText()}</p>
  </main>
`);
