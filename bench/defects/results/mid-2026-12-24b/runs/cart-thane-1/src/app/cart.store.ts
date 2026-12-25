import { action, computed, effect, signal, untrack } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export const cart = computed(async () => await fetchCart());

export const lines = computed(() => (cart() ?? []).filter((line) => line.quantity > 0));
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));

// The last failure, until the next change or refresh starts
export const failure = signal('');

effect(() => {
  const error = cart.error();
  // a failed first load is shown by the cart itself
  if (error && untrack(() => cart()) !== undefined) failure(`could not refresh: ${error.message}`);
});

export const refresh = () => {
  failure('');
  cart.reload();
};

// The saves of each line that the server has not answered
const unanswered = new Map<number, Set<Promise<unknown>>>();

export const save = action(async (id: number, quantity: number) => {
  failure('');
  cart.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, quantity } : row)), { key: id });
  const requests = unanswered.get(id) ?? new Set<Promise<unknown>>();
  unanswered.set(id, requests);
  const earlier = [...requests];
  const request = setQuantity(id, quantity);
  requests.add(request);
  try {
    await request;
  } finally {
    requests.delete(request);
  }
  failure('');
  // This choice has to stay over every read while an earlier save of the line is unanswered, so the action
  // goes on until those are in (it reloads again then). The read that this save asks for is not held back
  if (earlier.some((other) => requests.has(other))) {
    cart.reload();
    await Promise.allSettled(earlier);
  }
});

effect(() => {
  const error = save.error();
  if (error) failure(`could not save: ${error.message}`);
});

export const change = (id: number, by: number) => {
  const line = cart()?.find((row) => row.id === id);
  if (line) save(id, line.quantity + by);
};
