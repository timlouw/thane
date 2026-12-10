import type { CartLine } from './api.js';

/** The user's latest choice for a line, shown until the cart read after its save arrives */
export type Override = {
  quantity: number;
  /** the click that made this choice */
  token: number;
  /** the server accepted this choice */
  accepted: boolean;
  /** the cart read started after the last accepted save of this line; applying it (or a later one) ends the override */
  waitSeq: number | null;
};

export type State = {
  /** the cart as the server last gave it; null until the first answer */
  base: CartLine[] | null;
  /** message of a failed load while no cart has arrived yet */
  loadError: string | null;
  /** sequence number of the newest cart read applied */
  lastApplied: number;
  overrides: Record<number, Override>;
  /** saves in the air, per line */
  inFlight: Record<number, number>;
  /** saves in the air, all lines */
  saving: number;
  /** the last failure, shown when nothing is saving */
  failure: string | null;
};

export type Action =
  | { type: 'fetchStart' }
  | { type: 'fetchOk'; seq: number; cart: CartLine[] }
  | { type: 'fetchFail'; seq: number; message: string }
  | { type: 'change'; id: number; quantity: number; token: number }
  | { type: 'saveOk'; id: number; token: number; quantity: number; fetchSeq: number }
  | { type: 'saveFail'; id: number; token: number; message: string };

export const initialState: State = {
  base: null,
  loadError: null,
  lastApplied: 0,
  overrides: {},
  inFlight: {},
  saving: 0,
  failure: null,
};

function without<T>(record: Record<number, T>, id: number): Record<number, T> {
  const next = { ...record };
  delete next[id];
  return next;
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'fetchStart':
      return { ...state, failure: null, loadError: null };

    case 'fetchOk': {
      if (action.seq <= state.lastApplied) return state;
      const overrides: Record<number, Override> = {};
      for (const [key, ov] of Object.entries(state.overrides)) {
        const id = Number(key);
        const done =
          ov.accepted && (state.inFlight[id] ?? 0) === 0 && ov.waitSeq !== null && action.seq >= ov.waitSeq;
        if (!done) overrides[id] = ov;
      }
      return { ...state, base: action.cart, loadError: null, lastApplied: action.seq, overrides };
    }

    case 'fetchFail': {
      if (state.base === null) return { ...state, loadError: action.message };
      if (action.seq <= state.lastApplied) return state;
      return { ...state, failure: `could not refresh: ${action.message}` };
    }

    case 'change':
      return {
        ...state,
        overrides: {
          ...state.overrides,
          [action.id]: { quantity: action.quantity, token: action.token, accepted: false, waitSeq: null },
        },
        inFlight: { ...state.inFlight, [action.id]: (state.inFlight[action.id] ?? 0) + 1 },
        saving: state.saving + 1,
        failure: null,
      };

    case 'saveOk': {
      const inFlight = { ...state.inFlight, [action.id]: Math.max(0, (state.inFlight[action.id] ?? 0) - 1) };
      const base =
        state.base?.map((line) => (line.id === action.id ? { ...line, quantity: action.quantity } : line)) ??
        state.base;
      let overrides = state.overrides;
      const ov = overrides[action.id];
      if (ov) {
        const accepted = ov.accepted || ov.token === action.token;
        overrides = {
          ...overrides,
          [action.id]: { ...ov, accepted, waitSeq: accepted ? action.fetchSeq : ov.waitSeq },
        };
      }
      return { ...state, base, inFlight, overrides, saving: Math.max(0, state.saving - 1) };
    }

    case 'saveFail': {
      const left = Math.max(0, (state.inFlight[action.id] ?? 0) - 1);
      const inFlight = { ...state.inFlight, [action.id]: left };
      let overrides = state.overrides;
      const ov = overrides[action.id];
      if (ov) {
        if (ov.token === action.token) {
          // the latest choice was declined: back to what the server last gave
          overrides = without(overrides, action.id);
        } else if (ov.accepted && left === 0 && ov.waitSeq !== null && state.lastApplied >= ov.waitSeq) {
          overrides = without(overrides, action.id);
        }
      }
      return {
        ...state,
        inFlight,
        overrides,
        saving: Math.max(0, state.saving - 1),
        failure: `could not save: ${action.message}`,
      };
    }
  }
}

/** The lines as the page shows them: the server's cart with the user's pending choices, above 0 only */
export function shownLines(state: State): CartLine[] {
  if (state.base === null) return [];
  return state.base
    .map((line) => {
      const ov = state.overrides[line.id];
      return ov ? { ...line, quantity: ov.quantity } : line;
    })
    .filter((line) => line.quantity > 0);
}

export const money = (n: number): string => `R${n.toFixed(2)}`;
