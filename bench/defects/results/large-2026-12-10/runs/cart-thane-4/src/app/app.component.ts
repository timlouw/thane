import { css, defineComponent, html, repeat, when } from 'thane';
import { change, count, firstLoadError, lines, loaded, message, rand, read, refresh, status, total } from './cart.store.js';

export const App = defineComponent(() => ({
  template: html`
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">
        ${when(
          loaded(),
          html`
            <ul>
              ${repeat(
                lines(),
                (line) => html`
                  <li>
                    <span data-testid="line">${line.title} x${line.quantity} ${rand(line.price * line.quantity)}</span>
                    <button data-testid="more" @click=${change(line.id, 1)}>more</button>
                    <button data-testid="less" @click=${change(line.id, -1)}>less</button>
                  </li>
                `,
                { key: 'id', empty: html`<li>cart is empty</li>` },
              )}
            </ul>
          `,
          html`
            <div>
              ${when(
                firstLoadError(),
                (thrown) => html`
                  <p>
                    <span>cart error: ${message(thrown)}</span>
                    <button data-testid="retry-cart" @click=${read()}>retry</button>
                  </p>
                `,
                html`<p>loading cart</p>`,
              )}
            </div>
          `,
        )}
      </section>
      <p data-testid="total">Total: ${rand(total())}</p>
      <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
      <p data-testid="status">${status()}</p>
      <button data-testid="refresh" @click=${refresh()}>refresh</button>
    </main>
  `,
  styles: css`
    li {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
  `,
  onMount: () => {
    void read();
  },
}));
