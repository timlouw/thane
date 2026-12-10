import { fetchCart, setQuantity, type CartLine } from './api.js';

export type CartState = {
  /** a read has been applied: the cart has been shown at least once */
  loaded: boolean;
  /** the first load failed: its message, until a retry starts */
  loadError: string | null;
  /** the last failure to show in the status, until the next change or refresh */
  failure: string | null;
  /** product ids in the order of the last applied read */
  order: number[];
  /** title and price of every product seen */
  info: Record<number, { title: string; price: number }>;
  /** quantity the server last gave for each product */
  serverQty: Record<number, number>;
  /** the user's latest choice for a product, shown until the read that follows its last save */
  chosen: Record<number, number>;
  /** how many saves of each product are in the air */
  saves: Record<number, number>;
  /** for each product with a choice, the id of the read that must be applied before the choice is dropped */
  needsRead: Record<number, number>;
};

export type LineView = { id: number; title: string; quantity: number; cents: number };

const initial: CartState = {
  loaded: false,
  loadError: null,
  failure: null,
  order: [],
  info: {},
  serverQty: {},
  chosen: {},
  saves: {},
  needsRead: {},
};

const without = <T>(record: Record<number, T>, id: number): Record<number, T> => {
  const copy = { ...record };
  delete copy[id];
  return copy;
};

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** what the user sees for a product: the choice if there is one, else the server's quantity */
export function effective(s: CartState, id: number): number {
  return s.chosen[id] ?? s.serverQty[id] ?? 0;
}

/** the lines shown, in cart order, each with its line price in cents */
export function lineViews(s: CartState): LineView[] {
  const views: LineView[] = [];
  for (const id of s.order) {
    const info = s.info[id];
    const quantity = effective(s, id);
    if (!info || quantity <= 0) continue;
    views.push({ id, title: info.title, quantity, cents: Math.round(info.price * 100) * quantity });
  }
  return views;
}

export const money = (cents: number): string => `R${(cents / 100).toFixed(2)}`;

export type Cart = ReturnType<typeof createCart>;

export function createCart() {
  let state: CartState = initial;
  let started = false;
  let readCount = 0;
  let appliedRead = 0;
  const listeners = new Set<() => void>();

  const put = (next: CartState): void => {
    state = next;
    for (const listener of listeners) listener();
  };

  /** asks fetchCart() and returns the id of that read */
  function startRead(): number {
    const readId = ++readCount;
    fetchCart().then(
      (lines) => applyRead(readId, lines),
      (e: unknown) => failRead(errorText(e)),
    );
    return readId;
  }

  function applyRead(readId: number, lines: CartLine[]): void {
    if (readId <= appliedRead) return; // an older answer that arrived late
    appliedRead = readId;

    const serverQty: Record<number, number> = {};
    const info = { ...state.info };
    for (const line of lines) {
      serverQty[line.id] = line.quantity;
      info[line.id] = { title: line.title, price: line.price };
    }

    // a choice is dropped once no save of it is in the air and a read requested after its last save has come
    const chosen = { ...state.chosen };
    const needsRead = { ...state.needsRead };
    for (const key of Object.keys(chosen)) {
      const id = Number(key);
      if ((state.saves[id] ?? 0) === 0 && readId >= (needsRead[id] ?? Infinity)) {
        delete chosen[id];
        delete needsRead[id];
      }
    }

    put({
      ...state,
      loaded: true,
      loadError: null,
      order: lines.map((line) => line.id),
      info,
      serverQty,
      chosen,
      needsRead,
    });
  }

  function failRead(message: string): void {
    if (!state.loaded) put({ ...state, loadError: message });
    else put({ ...state, failure: `could not refresh: ${message}` });
  }

  function accepted(id: number, quantity: number): void {
    const readId = startRead();
    put({
      ...state,
      saves: { ...state.saves, [id]: Math.max(0, (state.saves[id] ?? 0) - 1) },
      serverQty: { ...state.serverQty, [id]: quantity },
      needsRead: { ...state.needsRead, [id]: readId },
    });
  }

  function declined(id: number, message: string): void {
    const remaining = Math.max(0, (state.saves[id] ?? 0) - 1);
    const done = remaining === 0;
    put({
      ...state,
      saves: { ...state.saves, [id]: remaining },
      chosen: done ? without(state.chosen, id) : state.chosen,
      needsRead: done ? without(state.needsRead, id) : state.needsRead,
      failure: `could not save: ${message}`,
    });
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getState(): CartState {
      return state;
    },

    /** loads the cart once, however often it is called */
    start(): void {
      if (started) return;
      started = true;
      startRead();
    },

    retry(): void {
      put({ ...state, loadError: null });
      startRead();
    },

    refresh(): void {
      put({ ...state, failure: null });
      startRead();
    },

    /** `delta` is +1 for more and -1 for less */
    change(id: number, delta: number): void {
      const current = effective(state, id);
      const next = current + delta;
      if (current <= 0 || next < 0) return;
      put({
        ...state,
        failure: null,
        chosen: { ...state.chosen, [id]: next },
        saves: { ...state.saves, [id]: (state.saves[id] ?? 0) + 1 },
      });
      setQuantity(id, next).then(
        (answer) => accepted(id, answer.quantity),
        (e: unknown) => declined(id, errorText(e)),
      );
    },
  };
}
