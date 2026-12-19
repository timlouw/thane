import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

const server = signal<CartLine[]>([]);
const choices = signal<Record<number, number>>({});
const open = signal<Record<number, number>>({});
const phase = signal<'loading' | 'error' | 'ok'>('loading');
const loadError = signal('');
const savesInAir = signal(0);
const failure = signal('');

export const cartPhase = phase;
export const cartLoadError = loadError;
export const saving = computed(() => savesInAir() > 0);
export const status = computed(() => (savesInAir() > 0 ? 'saving' : failure()));

export const lines = computed(() => {
  const picked = choices();
  return server()
    .map((line) => ({ ...line, quantity: line.id in picked ? picked[line.id]! : line.quantity }))
    .filter((line) => line.quantity > 0);
});
export const rows = computed(() =>
  lines().map((line) => ({
    id: line.id,
    text: `${line.title} x${line.quantity} ${money(line.price * line.quantity)}`,
  })),
);
export const totalText = computed(() => `Total: ${money(lines().reduce((sum, line) => sum + line.price * line.quantity, 0))}`);
export const countText = computed(() => {
  const n = lines().reduce((sum, line) => sum + line.quantity, 0);
  return n === 1 ? '1 item' : `${n} items`;
});

function money(value: number): string {
  return `R${value.toFixed(2)}`;
}

let started = 0;
let applied = 0;

const bumpOpen = (id: number, by: number) => {
  const next = { ...open(), [id]: (open()[id] ?? 0) + by };
  open(next);
  if (next[id]! <= 0) {
    const rest = { ...choices() };
    delete rest[id];
    choices(rest);
  }
};
const currentOf = (id: number): number => {
  const picked = choices();
  if (id in picked) return picked[id]!;
  return server().find((line) => line.id === id)?.quantity ?? 0;
};

const read = action(async (first: boolean) => {
  const mine = ++started;
  failure('');
  if (first) phase('loading');
  try {
    const answer = await fetchCart();
    if (mine > applied) {
      applied = mine;
      server(answer);
    }
    phase('ok');
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (first) {
      loadError(message);
      phase('error');
    } else {
      failure(`could not refresh: ${message}`);
    }
  }
});

export const load = () => {
  void read(true);
};
export const refresh = () => {
  void read(false);
};

const save = action(async (id: number, quantity: number) => {
  try {
    await setQuantity(id, quantity);
  } catch (e) {
    savesInAir(savesInAir() - 1);
    failure(`could not save: ${e instanceof Error ? e.message : String(e)}`);
    bumpOpen(id, -1);
    return;
  }
  savesInAir(savesInAir() - 1);
  const mine = ++started;
  failure('');
  try {
    const answer = await fetchCart();
    if (mine > applied) {
      applied = mine;
      server(answer);
    }
    phase('ok');
  } catch (e) {
    failure(`could not refresh: ${e instanceof Error ? e.message : String(e)}`);
    server(server().map((line) => (line.id === id ? { ...line, quantity } : line)));
  }
  bumpOpen(id, -1);
});

export const change = (id: number, delta: number) => {
  const quantity = Math.max(0, currentOf(id) + delta);
  failure('');
  choices({ ...choices(), [id]: quantity });
  bumpOpen(id, 1);
  savesInAir(savesInAir() + 1);
  void save(id, quantity);
};
