// The reference cart in Thane: the cart is an async computed, and a change is an action that shows the chosen
// quantity over it with optimistic() until the cart has been read again.
import { action, computed, defineComponent, html, repeat, when } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

const price = (amount: number): string => `R${amount.toFixed(2)}`;
const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

export const App = defineComponent(() => {
  const cart = computed(async () => fetchCart());
  // How many times each line has been changed. A change's quantity is shown only while it is its line's latest:
  // an earlier change whose save is still in the air when the cart is read after a later one would otherwise
  // show its own quantity over that answer
  const changes = new Map<number, number>();
  const change = action(async (id: number, quantity: number) => {
    const mine = (changes.get(id) ?? 0) + 1;
    changes.set(id, mine);
    cart.optimistic((lines) =>
      lines.map((line) => (line.id === id && changes.get(id) === mine ? { ...line, quantity } : line)),
    );
    await setQuantity(id, quantity);
  });

  const failed = computed(() => cart.error() !== undefined);
  const first = computed(() => cart() === undefined);
  const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
  const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
  const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));
  const status = computed(() => {
    if (change.pending()) return 'saving';
    if (change.error() !== undefined) return `could not save: ${message(change.error())}`;
    if (failed() && !first()) return `could not refresh: ${message(cart.error())}`;
    return '';
  });

  return html`
    <p data-testid="status">${status()}</p>
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
    <section data-testid="cart">
      ${when(first() && !failed(), html`<p>loading cart</p>`)}
      ${when(
        first() && failed(),
        html`<p>
          cart error: ${message(cart.error())}
          <button data-testid="retry-cart" @click=${cart.reload()}>retry</button>
        </p>`,
      )}
      ${when(!first() && lines().length === 0, html`<p>cart is empty</p>`)}
      <ul>
        ${repeat(
          lines(),
          (line) => html`
            <li>
              <span data-testid="line">${line.title} x${line.quantity} ${price(line.price * line.quantity)}</span>
              <button data-testid="more" @click=${change(line.id, line.quantity + 1)}>+</button>
              <button data-testid="less" @click=${change(line.id, line.quantity - 1)}>-</button>
            </li>
          `,
          { key: 'id' },
        )}
      </ul>
    </section>
    <p data-testid="total">Total: ${price(total())}</p>
    <p data-testid="count">${count() === 1 ? '1 item' : `${count()} items`}</p>
  `;
});
