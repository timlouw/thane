import { computed, signal } from 'thane';
import { fetchCart, setQuantity, type CartLine } from '../api.js';

type Detail = { title: string; price: number };

type State = {
  /** the lines, in the order the server listed them (lines at 0 stay here and are not shown) */
  ids: number[];
  details: Record<number, Detail>;
  /** the quantity the server last gave for each line */
  server: Record<number, number>;
  /** the quantity the user chose, kept until a cart read that came after its last save has arrived */
  choices: Record<number, number>;
  /** saves in the air, per line */
  saving: Record<number, number>;
  loaded: boolean;
  loadError: { message: string } | null;
  /** the status message of the last failed save or refresh */
  failure: string;
};

const state = signal<State>({
  ids: [],
  details: {},
  server: {},
  choices: {},
  saving: {},
  loaded: false,
  loadError: null,
  failure: '',
});

// Every request takes the next number when it is asked. An answer is applied only if no newer request has
// already given the same thing, so answers that arrive out of order cannot undo a newer one.
let counter = 0;
let listAge = 0;
const serverAge = new Map<number, number>(); // the request that gave server[id]
const choiceAge = new Map<number, number>(); // the change that set choices[id]
const settledAt = new Map<number, number>(); // the last save of a line that was accepted or declined

const shown = (s: State, id: number): number => s.choices[id] ?? s.server[id] ?? 0;

const withoutOne = (record: Record<number, number>, id: number): Record<number, number> => {
  const next = { ...record };
  if ((record[id] ?? 0) > 1) next[id] = record[id] - 1;
  else delete next[id];
  return next;
};

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function read(): Promise<void> {
  const asked = ++counter;
  try {
    applyCart(asked, await fetchCart());
  } catch (error) {
    failedRead(messageOf(error));
  }
}

function failedRead(message: string): void {
  const s = state();
  if (s.loaded) state({ ...s, failure: `could not refresh: ${message}` });
  else state({ ...s, loadError: { message } });
}

function applyCart(asked: number, cart: CartLine[]): void {
  const s = state();
  const details = { ...s.details };
  const server = { ...s.server };
  const choices = { ...s.choices };
  const listed = new Set(cart.map((line) => line.id));
  for (const line of cart) {
    details[line.id] = { title: line.title, price: line.price };
    if (asked > (serverAge.get(line.id) ?? 0)) {
      serverAge.set(line.id, asked);
      server[line.id] = line.quantity;
    }
  }
  for (const id of s.ids) {
    if (!listed.has(id) && asked > (serverAge.get(id) ?? 0)) {
      serverAge.set(id, asked);
      server[id] = 0;
    }
  }
  let ids = s.ids;
  if (asked > listAge) {
    listAge = asked;
    ids = [...cart.map((line) => line.id), ...s.ids.filter((id) => !listed.has(id))];
  }
  // a choice ends once its saves are all settled and a read that came after the last of them has arrived
  for (const key of Object.keys(choices)) {
    const id = Number(key);
    if (!s.saving[id] && asked > (settledAt.get(id) ?? -1)) delete choices[id];
  }
  state({ ...s, ids, details, server, choices, loaded: true, loadError: null });
}

function change(id: number, delta: number): void {
  const s = state();
  const quantity = shown(s, id) + delta;
  const asked = ++counter;
  choiceAge.set(id, asked);
  state({
    ...s,
    choices: { ...s.choices, [id]: quantity },
    saving: { ...s.saving, [id]: (s.saving[id] ?? 0) + 1 },
    failure: '',
  });
  void save(id, quantity, asked);
}

async function save(id: number, quantity: number, asked: number): Promise<void> {
  try {
    const saved = await setQuantity(id, quantity);
    accepted(id, asked, saved.quantity);
  } catch (error) {
    declined(id, asked, messageOf(error));
  }
}

function accepted(id: number, asked: number, quantity: number): void {
  const s = state();
  const server = { ...s.server };
  if (asked > (serverAge.get(id) ?? 0)) {
    serverAge.set(id, asked);
    server[id] = quantity;
  }
  const saving = withoutOne(s.saving, id);
  settledAt.set(id, ++counter);
  state({ ...s, server, saving });
  read();
}

function declined(id: number, asked: number, message: string): void {
  const s = state();
  const choices = { ...s.choices };
  // the line goes back to what the server last gave, unless a later change of it is still being decided
  if (choiceAge.get(id) === asked) delete choices[id];
  const saving = withoutOne(s.saving, id);
  state({ ...s, choices, saving, failure: `could not save: ${message}` });
  if (choices[id] !== undefined && !saving[id]) {
    settledAt.set(id, ++counter);
    read();
  }
}

/** asks the server for the cart: on page load, after a failed first load, and from the refresh button */
export function load(): void {
  read();
}

export function retry(): void {
  state({ ...state(), loadError: null });
  read();
}

export function refresh(): void {
  state({ ...state(), failure: '' });
  read();
}

export const more = (id: number): void => change(id, 1);
export const less = (id: number): void => change(id, -1);

export const loading = computed(() => {
  const s = state();
  return !s.loaded && s.loadError === null;
});
export const failed = computed(() => state().loadError);
export const lines = computed(() => {
  const s = state();
  return s.ids.filter((id) => shown(s, id) > 0);
});
export const empty = computed(() => state().loaded && lines().length === 0);

export const totalText = computed(() => {
  const s = state();
  const sum = lines().reduce((total, id) => total + (s.details[id]?.price ?? 0) * shown(s, id), 0);
  return `Total: R${sum.toFixed(2)}`;
});
export const countText = computed(() => {
  const s = state();
  const items = lines().reduce((total, id) => total + shown(s, id), 0);
  return items === 1 ? '1 item' : `${items} items`;
});
export const statusText = computed(() => {
  const s = state();
  return Object.keys(s.saving).length > 0 ? 'saving' : s.failure;
});

/** a line's text: `Blue mug x2 R240.00` */
export function lineText(id: number): string {
  const s = state();
  const detail = s.details[id];
  const quantity = shown(s, id);
  return `${detail?.title ?? ''} x${quantity} R${((detail?.price ?? 0) * quantity).toFixed(2)}`;
}
