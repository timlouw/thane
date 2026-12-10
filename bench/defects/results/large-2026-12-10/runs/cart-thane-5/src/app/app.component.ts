import { css, defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, lines, load, loadError, refresh, status, total } from './cart.store.js';

const money = (amount: number) => `R${amount.toFixed(2)}`;

export const App = defineComponent(() => ({
  template: html`
    <h1>Cart</h1>
    <section data-testid="cart">
      ${when(cart() === undefined && loadError() === '', html`<p>loading cart</p>`)}
      ${when(
        loadError() !== '',
        html`<p>cart error: ${loadError()} <button data-testid="retry-cart" @click=${refresh}>Retry</button></p>`,
      )}
      ${when(
        cart() !== undefined,
        html`<ul>
          ${repeat(
            lines(),
            (line) => html`
              <li>
                <span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span>
                <button data-testid="more" @click=${change(line.id, 1)}>more</button>
                <button data-testid="less" @click=${change(line.id, -1)}>less</button>
              </li>
            `,
            { key: 'id', empty: html`<li>cart is empty</li>` },
          )}
        </ul>`,
      )}
    </section>
    <p data-testid="total">Total: ${money(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
    <p data-testid="status">${status()}</p>
    <button data-testid="refresh" @click=${refresh}>Refresh</button>
  `,
  styles: css`
    :host {
      display: block;
      font-family: sans-serif;
    }
  `,
  onMount: () => {
    void load();
  },
}));
