import { defineComponent, html, repeat, when } from 'thane';
import { itemCount, lines, loadError, phase, refresh, status, step, totalCents } from './cart.store.js';

const money = (cents: number) => `R${(cents / 100).toFixed(2)}`;

export const App = defineComponent(
  () => html`
    <main>
      <section data-testid="cart">
        ${when(phase() === 'loading', html`<p>loading cart</p>`)}
        ${when(
          phase() === 'failed',
          html`
            <div>
              <p>cart error: ${loadError()}</p>
              <button data-testid="retry-cart" @click=${refresh}>Retry</button>
            </div>
          `,
        )}
        ${when(
          phase() === 'ready',
          html`
            <ul>
              ${repeat(
                lines(),
                (line) => html`
                  <li>
                    <span data-testid="line">${line.title} x${line.quantity} ${money(Math.round(line.price * 100) * line.quantity)}</span>
                    <button data-testid="more" @click=${() => step(line.id, 1)}>+</button>
                    <button data-testid="less" @click=${() => step(line.id, -1)}>-</button>
                  </li>
                `,
                { key: 'id', empty: html`<li>cart is empty</li>` },
              )}
            </ul>
          `,
        )}
      </section>
      <p data-testid="total">Total: ${money(totalCents())}</p>
      <p data-testid="count">${itemCount() === 1 ? '1 item' : `${itemCount()} items`}</p>
      <p data-testid="status">${status()}</p>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
    </main>
  `,
);
