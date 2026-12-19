import { defineComponent, html, repeat, when } from 'thane';
import { change, count, lines, load, loadError, phase, refresh, status, total } from './cart.store.js';

const money = (n: number) => `R${n.toFixed(2)}`;

export const App = defineComponent(() => ({
  template: html`
    <section>
      <div data-testid="cart">
        ${when(
          phase() === 'loading',
          html`<p>loading cart</p>`,
          when(
            phase() === 'failed',
            html`<p>cart error: ${loadError()} <button data-testid="retry-cart" @click=${load()}>retry</button></p>`,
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
      <button data-testid="refresh" @click=${refresh()}>refresh</button>
    </section>
  `,
  onMount: () => {
    void load();
  },
}));
