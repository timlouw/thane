import { action, computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

const money = (amount: number) => `R${amount.toFixed(2)}`;
const message = (thrown: unknown) => (thrown instanceof Error ? thrown.message : String(thrown));

export const App = defineComponent(() => {
  // The cart as the server last gave it, with the quantities the user chose over it until they are read back
  const cart = computed(async () => await fetchCart());

  // The last failure the status shows, cleared when a change or a refresh starts
  const failure = signal('');

  // The latest change of each line: only that one shows over what the server gave
  const latest = new Map<number, number>();
  let changes = 0;

  const save = action(async (id: number, quantity: number, change: number) => {
    cart.optimistic((shown) =>
      latest.get(id) === change ? shown.map((line) => (line.id === id ? { ...line, quantity } : line)) : shown,
    );
    // When the save is accepted the action returns, and the cart is read again
    await setQuantity(id, quantity);
  });

  effect(() => {
    const thrown = save.error();
    if (thrown !== undefined) untrack(() => failure(`could not save: ${message(thrown)}`));
  });
  effect(() => {
    const thrown = cart.error();
    if (thrown !== undefined && untrack(() => cart()) !== undefined) {
      untrack(() => failure(`could not refresh: ${message(thrown)}`));
    }
  });

  const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
  const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
  const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));
  const status = computed(() => (save.pending() ? 'saving' : failure()));
  const loaded = computed(() => cart() !== undefined);

  const change = (id: number, by: number) => {
    const line = untrack(() => cart())?.find((found) => found.id === id);
    if (!line) return;
    const quantity = Math.max(0, line.quantity + by);
    const made = ++changes;
    latest.set(id, made);
    failure('');
    void save(id, quantity, made);
  };

  const refresh = () => {
    failure('');
    cart.reload();
  };

  return html`
    <main>
      <h1>Cart</h1>
      <div data-testid="cart">
        ${when(
          loaded(),
          html`
            <ul>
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
            </ul>
          `,
          html`
            <div>
              ${when(
                cart.error(),
                (thrown) => html`
                  <p>
                    cart error: ${message(thrown)}
                    <button data-testid="retry-cart" @click=${cart.reload()}>retry</button>
                  </p>
                `,
                html`<p>loading cart</p>`,
              )}
            </div>
          `,
        )}
      </div>
      <p data-testid="total">Total: ${money(total())}</p>
      <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
      <p data-testid="status">${status()}</p>
      <button data-testid="refresh" @click=${refresh}>refresh</button>
    </main>
  `;
});
