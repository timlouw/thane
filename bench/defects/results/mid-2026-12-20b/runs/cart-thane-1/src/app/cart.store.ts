import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

export type Line = { id: number; title: string; price: number; quantity: number };
type Choice = { quantity: number; seq: number; minFetch: number };

export const server = signal<Line[] | undefined>(undefined);
export const loadError = signal<string>('');
export const choices = signal<Record<number, Choice>>({});
export const saving = signal(0);
export const failure = signal('');

let fetchCounter = 0;
let appliedFetch = 0;
let changeCounter = 0;

export const lines = computed(() => {
  const own = choices();
  return (server() ?? [])
    .map((line) => {
      const choice = own[line.id];
      return choice ? { ...line, quantity: choice.quantity } : line;
    })
    .filter((line) => line.quantity > 0);
});
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));
export const status = computed(() =>
  saving() > 0 ? 'saving' : failure(),
);
export const view = computed(() => {
  if (server() === undefined) return loadError() ? 'error' : 'loading';
  return lines().length > 0 ? 'lines' : 'empty';
});

const read = action(async (kind: string, id: number) => {
  failure('');
  if (kind === 'initial') loadError('');
  try {
    const answer = await fetchCart();
    if (id < appliedFetch) return;
    appliedFetch = id;
    server(answer);
    loadError('');
    const next: Record<number, Choice> = {};
    for (const key of Object.keys(choices())) {
      const choice = choices()[Number(key)];
      if (!(choice.minFetch > 0 && id >= choice.minFetch)) next[Number(key)] = choice;
    }
    choices(next);
  } catch (error) {
    const message = (error as Error).message;
    if (kind === 'initial') loadError(message || 'failed');
    failure(`could not refresh: ${message}`);
  }
});

export const load = (kind: string) => read(kind, ++fetchCounter);

const save = action(async (id: number, quantity: number, seq: number) => {
  let ok = false;
  let message = '';
  try {
    await setQuantity(id, quantity);
    ok = true;
  } catch (error) {
    message = (error as Error).message;
  }
  saving(saving() - 1);
  const mine = choices()[id];
  const latest = mine !== undefined && mine.seq === seq;
  if (ok) {
    const fid = ++fetchCounter;
    if (latest) choices({ ...choices(), [id]: { ...mine, minFetch: fid } });
    read('refresh', fid);
  } else {
    failure(`could not save: ${message}`);
    if (latest) {
      const next = { ...choices() };
      delete next[id];
      choices(next);
    }
  }
});

export const change = (id: number, delta: number) => {
  const line = lines().find((one) => one.id === id);
  if (!line) return;
  const quantity = Math.max(0, line.quantity + delta);
  const seq = ++changeCounter;
  failure('');
  choices({ ...choices(), [id]: { quantity, seq, minFetch: 0 } });
  saving(saving() + 1);
  save(id, quantity, seq);
};
