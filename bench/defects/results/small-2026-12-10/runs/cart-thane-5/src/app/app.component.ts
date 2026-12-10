import { defineComponent, html, repeat, when } from 'thane';
import {
  countText,
  empty,
  failed,
  less,
  lineText,
  lines,
  load,
  loading,
  more,
  refresh,
  retry,
  statusText,
  totalText,
} from './cart.store.js';

export const App = defineComponent(() => ({
  template: html`
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">
        ${when(loading(), html`<p>loading cart</p>`)}
        ${when(
          failed(),
          (failure) => html`<p>cart error: ${failure.message}</p>
            <button data-testid="retry-cart" @click=${retry}>retry</button>`,
        )}
        ${when(empty(), html`<p>cart is empty</p>`)}
        <ul>
          ${repeat(
            lines(),
            (id) => html`<li>
              <span data-testid="line">${lineText(id)}</span>
              <button data-testid="more" @click=${() => more(id)}>more</button>
              <button data-testid="less" @click=${() => less(id)}>less</button>
            </li>`,
            { key: (id) => id },
          )}
        </ul>
      </section>
      <p data-testid="total">${totalText()}</p>
      <p data-testid="count">${countText()}</p>
      <p data-testid="status">${statusText()}</p>
      <button data-testid="refresh" @click=${refresh}>refresh</button>
    </main>
  `,
  onMount: () => load(),
}));
