import { defineComponent, html, repeat, when } from 'thane';
import { change, count, lines, load, loadError, phase, status, total } from './cart.store.js';

load(true);

const money = (n: number) => `R${n.toFixed(2)}`;

export const App = defineComponent(() => html`
  <main>
    <h1>Cart</h1>
    <div data-testid="cart">
      ${when(phase() === 'loading', html`<p>loading cart</p>`, html`${when(phase() === 'error', html`<p>cart error: ${loadError()}</p><button data-testid="retry-cart" @click=${load(true)}>Retry</button>`, html`${when(lines().length === 0, html`<p>cart is empty</p>`)}`)}`)}
      <ul>
        ${repeat(
          lines(),
          (line) => html`<li><span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span> <button data-testid="more" @click=${change(line.id, 1)}>more</button> <button data-testid="less" @click=${change(line.id, -1)}>less</button></li>`,
          { key: 'id' },
        )}
      </ul>
    </div>
    <button data-testid="refresh" @click=${load(false)}>Refresh</button>
    ${when(load.error() || change.error(), html`<small></small>`)}
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: ${money(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
  </main>
`);
