import { action, computed, defineComponent, html, repeat, when } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

const cart = computed(async () => fetchCart());

const save = action(async (id: number, quantity: number) => {
  cart.optimistic(
    (rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)),
    { key: id },
  );
  await setQuantity(id, quantity);
});

const lines = computed(() => (cart() ?? []).filter((row) => row.quantity > 0));
const total = computed(() => lines().reduce((sum, row) => sum + row.price * row.quantity, 0));
const count = computed(() => lines().reduce((sum, row) => sum + row.quantity, 0));
const status = computed(() => {
  if (save.pending()) return 'saving';
  const saveError = save.error();
  if (saveError) return `could not save: ${saveError.message}`;
  const loadError = cart.error();
  if (loadError && cart()) return `could not refresh: ${loadError.message}`;
  return '';
});

export const App = defineComponent(() => {
  const empty = html`<p>cart is empty</p>`;
  return html`
    <div data-testid="cart">
      ${when(
        cart,
        (rows) => html`<div>${when(
          rows.length >= 0 && lines().length > 0,
          html`<ul>
            ${repeat(
              lines(),
              (row) => html`<li>
                <span data-testid="line">${row.title} x${row.quantity} R${(row.price * row.quantity).toFixed(2)}</span>
                <button data-testid="more" @click=${save(row.id, row.quantity + 1)}>more</button>
                <button data-testid="less" @click=${save(row.id, row.quantity - 1)}>less</button>
              </li>`,
              { key: 'id' },
            )}
          </ul>`,
          empty,
        )}</div>`,
        {
          loading: html`<p>loading cart</p>`,
          failed: html`<p>cart error: ${cart.error()?.message}</p>
            <button data-testid="retry-cart" @click=${cart.reload()}>retry</button>`,
        },
      )}
    </div>
    <p data-testid="status">${status()}</p>
    <p data-testid="total">Total: R${total().toFixed(2)}</p>
    <p data-testid="count">${count()} ${count() === 1 ? 'item' : 'items'}</p>
    <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
  `;
});
