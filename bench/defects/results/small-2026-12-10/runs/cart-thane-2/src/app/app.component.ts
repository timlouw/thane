import { defineComponent, html, repeat, when } from 'thane';
import {
  change,
  count,
  empty,
  loadFailure,
  loading,
  lineText,
  lines,
  money,
  readCart,
  refresh,
  saveLine,
  status,
  total,
} from './cart.store.js';

export const App = defineComponent(() => ({
  template: html`
    <main>
      <section data-testid="cart">
        ${when(loading(), html`<p>loading cart</p>`)}
        ${when(
          loadFailure(),
          (failed) => html`<p>cart error: ${failed.message}</p>
            <button data-testid="retry-cart" @click=${() => refresh()}>retry</button>`,
        )}
        ${when(empty(), html`<p>cart is empty</p>`)}
        <ul>
          ${repeat(
            lines(),
            (line) => html`<li>
              <span data-testid="line">${lineText(line.id)}</span>
              <button data-testid="more" @click=${() => change(line.id, 1)}>more</button>
              <button data-testid="less" @click=${() => change(line.id, -1)}>less</button>
            </li>`,
            { key: 'id' },
          )}
        </ul>
      </section>
      <p data-testid="total">Total: ${money(total())}</p>
      <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
      <p data-testid="status">${status()}</p>
        ${when(saveLine.error(), html`<span data-testid="save-failed" hidden></span>`)}
        ${when(readCart.error(), html`<span data-testid="read-failed" hidden></span>`)}
      <button data-testid="refresh" @click=${() => refresh()}>refresh</button>
    </main>
  `,
  onMount: () => refresh(),
}));
