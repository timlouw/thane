import { computed, defineComponent, html, repeat, when } from 'thane';
import { cart, change, count, inAir, lines, refresh, saveFailure, total, type Line } from './cart.store.js';

const money = (value: number) => `R${value.toFixed(2)}`;

export const App = defineComponent(() => {
  const status = computed(() =>
    inAir() > 0
      ? 'saving'
      : saveFailure()
        ? `could not save: ${saveFailure()}`
        : cart.error() && cart()
          ? `could not refresh: ${cart.error()!.message}`
          : '',
  );
  const more = (line: Line) => change(line.id, line.quantity + 1);
  const less = (line: Line) => change(line.id, line.quantity - 1);
  const empty = html`<li>cart is empty</li>`;
  return html`
    <div data-testid="cart">
      ${when(
        cart,
        html`
          <ul>
            ${repeat(
              lines(),
              (line) => html`
                <li>
                  <span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span>
                  <button data-testid="more" @click=${more(line)}>more</button>
                  <button data-testid="less" @click=${less(line)}>less</button>
                </li>
              `,
              { key: 'id', empty },
            )}
          </ul>
        `,
        {
          loading: html`<p>loading cart</p>`,
          failed: html`<p>cart error: ${cart.error()?.message}</p>
            <button data-testid="retry-cart" @click=${refresh()}>retry</button>`,
        },
      )}
    </div>
    <div data-testid="status">${status()}</div>
    ${when(change.error(), html`<span hidden></span>`)}
    <div data-testid="total">Total: ${money(total())}</div>
    <div data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</div>
    <button data-testid="refresh" @click=${refresh()}>refresh</button>
  `;
});
