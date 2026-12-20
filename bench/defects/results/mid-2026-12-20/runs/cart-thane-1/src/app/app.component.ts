import { action, computed, defineComponent, html, repeat, when } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

type Line = { id: number; title: string; price: number; quantity: number };

const cart = computed(async () => (await fetchCart()) as Line[]);
const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));
const money = (n: number) => `R${n.toFixed(2)}`;

const change = action(async (line: Line, delta: number) => {
  const quantity = Math.max(0, line.quantity + delta);
  cart.optimistic((rows) => rows.map((row) => (row.id === line.id ? { ...row, quantity } : row)), {
    key: `quantity ${line.id}`,
  });
  await setQuantity(line.id, quantity);
  cart.reload();
});

const status = computed(() => {
  if (change.pending()) return 'saving';
  const saveError = change.error();
  if (saveError) return `could not save: ${saveError.message}`;
  const refreshError = cart.error();
  if (refreshError && cart()) return `could not refresh: ${refreshError.message}`;
  return '';
});

export const App = defineComponent(() => html`
  <div>
    <div data-testid="cart">
      ${when(
        cart,
        html`<ul>
          ${repeat(
            lines(),
            (line) => html`<li>
              <span data-testid="line">${line.title} x${line.quantity} ${money(line.price * line.quantity)}</span>
              <button data-testid="more" @click=${change(line, 1)}>+</button>
              <button data-testid="less" @click=${change(line, -1)}>-</button>
            </li>`,
            { key: 'id', empty: html`<li>cart is empty</li>` },
          )}
        </ul>`,
        {
          loading: html`<p>loading cart</p>`,
          failed: html`<p>cart error: ${cart.error()?.message}</p>
            <button data-testid="retry-cart" @click=${cart.reload()}>retry</button>`,
        },
      )}
    </div>
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: ${money(total())}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
  </div>
`);
