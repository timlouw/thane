// The reference cart in Thane: the cart is an async computed, and a change is an action that shows the chosen
// quantity over it with optimistic() until the cart has been read again. The value is given with the line's id as
// its key, so a line that is changed again shows its latest choice in whatever order the saves are answered.
// The page is a condition on the cart's value, which stays through a refresh that fails: the lines stay, and the
// status says that the refresh failed. A first load that fails has no value, and shows the failure in its place.
import { action, computed, defineComponent, html, repeat, when } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

const price = (amount: number): string => `R${amount.toFixed(2)}`;
export const App = defineComponent(() => {
  const cart = computed(async () => fetchCart());
  const change = action(async (id: number, quantity: number) => {
    cart.optimistic((lines) => lines.map((line) => (line.id === id ? { ...line, quantity } : line)), { key: id });
    await setQuantity(id, quantity);
  });

  const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
  const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
  const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));
  const status = computed(() => {
    if (change.pending()) return 'saving';
    if (change.error()) return `could not save: ${change.error()?.message}`;
    if (cart() && cart.error()) return `could not refresh: ${cart.error()?.message}`;
    return '';
  });

  return html`
    <p data-testid="status">${status()}</p>
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
    <section data-testid="cart">
      ${when(
        cart(),
        html`
          ${when(lines().length === 0, html`<p>cart is empty</p>`)}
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
        `,
        when(
          cart.error(),
          (error) =>
            html`<p>
              cart error: ${error.message}
              <button data-testid="retry-cart" @click=${cart.reload()}>retry</button>
            </p>`,
          html`<p>loading cart</p>`,
        ),
      )}
    </section>
    <p data-testid="total">Total: ${price(total())}</p>
    <p data-testid="count">${count() === 1 ? '1 item' : `${count()} items`}</p>
  `;
});
