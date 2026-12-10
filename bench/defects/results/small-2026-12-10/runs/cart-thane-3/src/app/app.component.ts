import { defineComponent, html, repeat, when } from 'thane';
import {
  change,
  countText,
  first,
  firstError,
  isEmpty,
  lines,
  refresh,
  statusText,
  threw,
  totalText,
} from './cart.store.js';

export const App = defineComponent(() => ({
  template: html`
    <main>
      <h1>Cart</h1>
      <div data-testid="cart">
        ${when(first() === 'loading', html`<p>loading cart</p>`)}
        ${when(first() === 'failed', html`<p>cart error: ${firstError()}</p>`)}
        ${when(isEmpty(), html`<p>cart is empty</p>`)}
        <ul>
          ${repeat(
            lines(),
            (line) => html`<li>
              <span data-testid="line">${line.text}</span>
              <button data-testid="more" @click=${change(line.id, 1)}>more</button>
              <button data-testid="less" @click=${change(line.id, -1)}>less</button>
            </li>`,
            { key: 'id' },
          )}
        </ul>
      </div>
      ${when(first() === 'failed', html`<button data-testid="retry-cart" @click=${refresh}>Retry</button>`)}
      <button data-testid="refresh" @click=${refresh}>refresh</button>
      <p data-testid="status">${statusText()}</p>
      <p data-testid="total">${totalText()}</p>
      <p data-testid="count">${countText()}</p>
      ${when(threw(), html`<span hidden></span>`)}
    </main>
  `,
  onMount: () => refresh(),
}));
