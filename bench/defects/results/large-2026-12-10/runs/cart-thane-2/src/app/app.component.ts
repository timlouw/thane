import { css, defineComponent, html, repeat, when } from 'thane';
import { change, count, items, lines, loadError, loaded, price, refresh, status, total } from './cart.store.js';

export const App = defineComponent(() => ({
  template: html`
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">
        ${when(!loaded() && loadError() === '', html`<p>loading cart</p>`)}
        ${when(
          loadError(),
          (message) => html`
            <p>
              ${message}
              <button data-testid="retry-cart" @click=${refresh}>Retry</button>
            </p>
          `,
        )}
        ${when(
          loaded(),
          html`
            <ul>
              ${repeat(
                lines(),
                (line) => html`
                  <li>
                    <span data-testid="line">${line.title} x${line.quantity} ${price(line.price * line.quantity)}</span>
                    <button data-testid="more" @click=${change(line.id, 1)}>+</button>
                    <button data-testid="less" @click=${change(line.id, -1)}>-</button>
                  </li>
                `,
                { key: 'id', empty: html`<li>cart is empty</li>` },
              )}
            </ul>
          `,
        )}
      </section>
      <p data-testid="total">Total: ${price(total())}</p>
      <p data-testid="count">${items(count())}</p>
      <p data-testid="status">${status()}</p>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
    </main>
  `,
  styles: css`
    :host {
      display: block;
      font-family: sans-serif;
    }
    li {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
  `,
}));
