import { defineComponent, html, repeat, when } from 'thane';
import { change, count, lineText, loadError, phase, refresh, retry, status, total, visible } from './cart.store.js';

export const App = defineComponent(() => ({
  template: html`
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">
        ${when(phase() === 'loading', html`<p>loading cart</p>`)}
        ${when(
          phase() === 'error',
          html`<p>cart error: ${loadError()}</p>
            <button data-testid="retry-cart" @click=${retry}>Retry</button>`,
        )}
        ${when(
          phase() === 'ready',
          html`<ul>
            ${repeat(
              visible(),
              (line) => html`<li>
                <span data-testid="line">${lineText(line)}</span>
                <button data-testid="more" @click=${change(line.id, 1)}>more</button>
                <button data-testid="less" @click=${change(line.id, -1)}>less</button>
              </li>`,
              { key: 'id', empty: html`<li>cart is empty</li>` },
            )}
          </ul>`,
        )}
      </section>
      <p data-testid="total">${total()}</p>
      <p data-testid="count">${count()}</p>
      <p data-testid="status">${status()}</p>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
    </main>
  `,
  onMount: () => refresh(),
}));
