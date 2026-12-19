import { defineComponent, html, repeat, when } from 'thane';
import { change, count, firstError, lines, load, loadingFirst, refresh, status, total } from './cart.store.js';

export const App = defineComponent(() => {
  return {
    template: html`
      <div data-testid="cart">
        ${when(
          loadingFirst(),
          html`<p>loading cart</p>`,
          when(
            firstError() !== '',
            html`<p>cart error: ${firstError()}</p><button data-testid="retry-cart" @click=${load()}>Retry</button>`,
            when(
              lines().length === 0,
              html`<p>cart is empty</p>`,
              html`<ul>
                ${repeat(
                  lines(),
                  (line) => html`<li>
                    <span data-testid="line">${line.title} x${line.quantity} R${(line.price * line.quantity).toFixed(2)}</span>
                    <button data-testid="more" @click=${change(line.id, 1)}>+</button>
                    <button data-testid="less" @click=${change(line.id, -1)}>-</button>
                  </li>`,
                  { key: 'id' },
                )}
              </ul>`,
            ),
          ),
        )}
      </div>
      <button data-testid="refresh" @click=${refresh()}>Refresh</button>
      ${when(change.error(), (e) => html`<i hidden>${e.message}</i>`)}
      <p data-testid="status">${status()}</p>
      <p data-testid="total">${total()}</p>
      <p data-testid="count">${count()}</p>
    `,
    onMount: () => {
      load();
    },
  };
});
