import { defineComponent, html, repeat, when } from 'thane';
import { loadError, change, count, lines, load, status, total, view } from './cart.store.js';

export const App = defineComponent(() => ({
  template: html`
    <div data-testid="cart">
      ${when(
        view() === 'loading',
        html`loading cart`,
        when(
          view() === 'error',
          html`<span>cart error: ${loadError()}</span> <button data-testid="retry-cart" @click=${load('initial')}>Retry</button>`,
          when(
            view() === 'empty',
            html`cart is empty`,
            html`<ul>
              ${repeat(
                lines(),
                (line) => html`<li>
                  <span data-testid="line">${line.title} x${line.quantity} R${(line.price * line.quantity).toFixed(2)}</span>
                  <button data-testid="more" @click=${change(line.id, 1)}>more</button>
                  <button data-testid="less" @click=${change(line.id, -1)}>less</button>
                </li>`,
                { key: 'id' },
              )}
            </ul>`,
          ),
        ),
      )}
    </div>
    <button data-testid="refresh" @click=${load('refresh')}>refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: R${total().toFixed(2)}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
  `,
  onMount: () => {
    load('initial');
  },
}));
