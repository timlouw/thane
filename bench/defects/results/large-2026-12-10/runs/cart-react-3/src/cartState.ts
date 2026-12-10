import type { CartLine } from './api';

/** What the user chose for a line, held until the server's cart read after its saves has arrived. */
export type Override = {
  qty: number;
  version: number;
  /** the save of this choice was accepted */
  latestAccepted: boolean;
  /** the read that must arrive before the choice gives way to the server's cart */
  readAfter: number | null;
  readArrived: boolean;
};

export type State = {
  phase: 'loading' | 'error' | 'ready';
  loadError: string;
  base: CartLine[];
  appliedSeq: number;
  overrides: Record<number, Override>;
  /** saves in the air, per line */
  pending: Record<number, number>;
  saving: number;
  message: string;
};

export type Action =
  | { type: 'fetchStart'; user: boolean }
  | { type: 'fetchOk'; seq: number; cart: CartLine[] }
  | { type: 'fetchFail'; seq: number; message: string }
  | { type: 'change'; id: number; qty: number; version: number }
  | { type: 'saveOk'; id: number; version: number; quantity: number; readSeq: number }
  | { type: 'saveFail'; id: number; version: number; message: string };

export const initialState: State = {
  phase: 'loading',
  loadError: '',
  base: [],
  appliedSeq: 0,
  overrides: {},
  pending: {},
  saving: 0,
  message: '',
};

function settle(overrides: Record<number, Override>, pending: Record<number, number>): Record<number, Override> {
  const out: Record<number, Override> = {};
  for (const [key, o] of Object.entries(overrides)) {
    const id = Number(key);
    if (o.latestAccepted && o.readArrived && (pending[id] ?? 0) === 0) continue;
    out[id] = o;
  }
  return out;
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'fetchStart':
      return {
        ...state,
        phase: state.phase === 'error' ? 'loading' : state.phase,
        message: action.user ? '' : state.message,
      };
    case 'fetchOk': {
      if (action.seq < state.appliedSeq) return state;
      const overrides: Record<number, Override> = {};
      for (const [key, o] of Object.entries(state.overrides)) {
        const arrived = o.latestAccepted && o.readAfter !== null && action.seq >= o.readAfter;
        overrides[Number(key)] = arrived ? { ...o, readArrived: true } : o;
      }
      return {
        ...state,
        phase: 'ready',
        loadError: '',
        base: action.cart,
        appliedSeq: action.seq,
        overrides: settle(overrides, state.pending),
      };
    }
    case 'fetchFail': {
      if (action.seq < state.appliedSeq) return state;
      if (state.phase !== 'ready') return { ...state, phase: 'error', loadError: action.message };
      return { ...state, message: `could not refresh: ${action.message}` };
    }
    case 'change':
      return {
        ...state,
        overrides: {
          ...state.overrides,
          [action.id]: {
            qty: action.qty,
            version: action.version,
            latestAccepted: false,
            readAfter: null,
            readArrived: false,
          },
        },
        pending: { ...state.pending, [action.id]: (state.pending[action.id] ?? 0) + 1 },
        saving: state.saving + 1,
        message: '',
      };
    case 'saveOk': {
      const pending = { ...state.pending, [action.id]: Math.max(0, (state.pending[action.id] ?? 0) - 1) };
      const base = state.base.map((line) =>
        line.id === action.id ? { ...line, quantity: action.quantity } : line,
      );
      const overrides = { ...state.overrides };
      const o = overrides[action.id];
      if (o) {
        overrides[action.id] = {
          ...o,
          latestAccepted: o.latestAccepted || o.version === action.version,
          readAfter: action.readSeq,
          readArrived: false,
        };
      }
      return { ...state, base, pending, overrides: settle(overrides, pending), saving: state.saving - 1 };
    }
    case 'saveFail': {
      const pending = { ...state.pending, [action.id]: Math.max(0, (state.pending[action.id] ?? 0) - 1) };
      const overrides = { ...state.overrides };
      const o = overrides[action.id];
      if (o && o.version === action.version) delete overrides[action.id];
      return {
        ...state,
        pending,
        overrides: settle(overrides, pending),
        saving: state.saving - 1,
        message: `could not save: ${action.message}`,
      };
    }
  }
}

export function shownLines(state: State): CartLine[] {
  return state.base
    .map((line) => {
      const o = state.overrides[line.id];
      return o ? { ...line, quantity: o.qty } : line;
    })
    .filter((line) => line.quantity > 0);
}
