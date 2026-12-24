import type { CartLine } from './api.js';

/** A line the user has changed and that the server's cart has not caught up with yet. */
type Edit = {
  /** The quantity to show; null once the latest save was declined. */
  choice: number | null;
  /** The number of the latest save. */
  latest: number;
  /** Saves of this line not answered yet. */
  inAir: number;
  /** The first cart read asked after the last accepted save; 0 while none was accepted. */
  barrier: number;
};

type Failure = { kind: 'save' | 'refresh'; message: string };

export type State = {
  /** The cart as the server last gave it; null until the first answer. */
  server: CartLine[] | null;
  loadError: string | null;
  /** The number of the newest read whose answer was taken. */
  applied: number;
  edits: Record<number, Edit>;
  /** Accepted saves, which a read asked before them does not know about. */
  accepted: Record<number, { quantity: number; barrier: number }>;
  failure: Failure | null;
};

export type Action =
  | { type: 'retry' }
  | { type: 'refresh' }
  | { type: 'reread' }
  | { type: 'read'; seq: number; lines: CartLine[] }
  | { type: 'readFailed'; message: string }
  | { type: 'change'; id: number; quantity: number; save: number }
  | { type: 'accepted'; id: number; quantity: number; save: number; barrier: number }
  | { type: 'declined'; id: number; save: number; message: string };

export const initialState: State = {
  server: null,
  loadError: null,
  applied: 0,
  edits: {},
  accepted: {},
  failure: null,
};

/** Drops the edits whose saves have all answered and whose following read has arrived. */
function release(state: State): State {
  const edits = Object.fromEntries(
    Object.entries(state.edits).filter(
      ([, edit]) => edit.inAir > 0 || (edit.choice !== null && state.applied < edit.barrier),
    ),
  );
  return { ...state, edits };
}

/** The answer of read number `seq`, corrected by what is known to be newer than it. */
function merge(state: State, seq: number, answer: CartLine[]): CartLine[] {
  const lines = answer.map((line) => {
    const saved = state.accepted[line.id];
    return saved && seq < saved.barrier ? { ...line, quantity: saved.quantity } : line;
  });
  // A changed line stays on the page even if an answer in between leaves it out.
  state.server?.forEach((old, index) => {
    const edit = state.edits[old.id];
    const held = edit !== undefined && (edit.inAir > 0 || seq < edit.barrier);
    if (held && !lines.some((line) => line.id === old.id)) lines.splice(index, 0, old);
  });
  return lines;
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'retry':
      return { ...state, loadError: null };
    case 'refresh':
      return { ...state, failure: null };
    case 'reread':
      return state.failure?.kind === 'refresh' ? { ...state, failure: null } : state;
    case 'read':
      // An answer to an older question than one already shown is out of date.
      if (action.seq <= state.applied) return state;
      return release({
        ...state,
        server: merge(state, action.seq, action.lines),
        applied: action.seq,
        loadError: null,
      });
    case 'readFailed':
      return state.server === null
        ? { ...state, loadError: action.message }
        : { ...state, failure: { kind: 'refresh', message: action.message } };
    case 'change': {
      const edit = state.edits[action.id];
      return {
        ...state,
        failure: null,
        edits: {
          ...state.edits,
          [action.id]: {
            choice: action.quantity,
            latest: action.save,
            inAir: (edit?.inAir ?? 0) + 1,
            barrier: edit?.barrier ?? 0,
          },
        },
      };
    }
    case 'accepted': {
      const { id, quantity, barrier } = action;
      const edit = state.edits[id];
      if (!edit) return state;
      return release({
        ...state,
        server: state.server?.map((line) => (line.id === id ? { ...line, quantity } : line)) ?? null,
        accepted: { ...state.accepted, [id]: { quantity, barrier } },
        edits: { ...state.edits, [id]: { ...edit, inAir: edit.inAir - 1, barrier } },
      });
    }
    case 'declined': {
      const edit = state.edits[action.id];
      if (!edit) return state;
      return release({
        ...state,
        failure: { kind: 'save', message: action.message },
        edits: {
          ...state.edits,
          [action.id]: {
            ...edit,
            inAir: edit.inAir - 1,
            choice: edit.latest === action.save ? null : edit.choice,
          },
        },
      });
    }
  }
}
