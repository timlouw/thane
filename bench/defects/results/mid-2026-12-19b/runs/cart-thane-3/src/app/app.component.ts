import { action, computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

const cart = computed(async () => fetchCart());

const save = action(async (id: number, quantity: number) => {
  cart.optimistic(
    (rows) => (rows ?? []).map((row) => (row.id === id ? { ...row, quantity } : row)),
    { key: id },
  );
  await setQuantity(id, quantity);
  cart.reload();
});

const lines = computed(() => (cart() ?? []).filter((row) => row.quantity > 0));
const money = (n: number) => `R${n.toFixed(2)}`;
const total = () => `Total: ${money(lines().reduce((sum, row) => sum + row.price * row.quantity, 0))}`;
const count = () => {
  const n = lines().reduce((sum, row) => sum + row.quantity, 0);
  return `${n} ${n === 1 ? 'item' : 'items'}`;
};
const failure = signal('');
effect(() => {
  if (save.pending() || cart.loading()) failure('');
});
effect(() => {
  const error = save.error();
  if (error) failure(`could not save: ${error.message}`);
});
effect(() => {
  const error = cart.error();
  if (error && untrack(() => cart() !== undefined)) failure(`could not refresh: ${error.message}`);
});
const status = () => (save.pending() ? 'saving' : failure());

export const App = defineComponent(() => html`
  <div data-testid="cart">
    ${when(cart.loading() && cart() === undefined, html`loading cart`,
      when(cart() === undefined, html`<span>cart error: ${cart.error()?.message}</span> <button data-testid="retry-cart" @click=${cart.reload()}>Retry</button>`,
        when(lines().length === 0, html`cart is empty`,
          html`<ul>${repeat(lines(), (row) => html`<li><span data-testid="line">${row.title} x${row.quantity} ${money(row.price * row.quantity)}</span> <button data-testid="more" @click=${save(row.id, row.quantity + 1)}>more</button> <button data-testid="less" @click=${save(row.id, row.quantity - 1)}>less</button></li>`, { key: 'id' })}</ul>`)))}
  </div>
  <button data-testid="refresh" @click=${cart.reload()}>refresh</button>
  <p data-testid="status">${status()}</p>
  <p data-testid="total">${total()}</p>
  <p data-testid="count">${count()}</p>
`);
