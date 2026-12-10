import { useCallback, useEffect, useReducer, useRef, type ReactNode } from 'react';
import { fetchCart, setQuantity, type CartLine } from './api';

interface State {
  /** the last cart the server answered with; null until the first answer */
  base: CartLine[] | null;
  /** the message of a failed first load */
  loadError: string | null;
  /** the quantity the user chose for a line, kept until a cart read taken after its save confirms it */
  overrides: Record<number, number>;
  /** the sequence number of the latest change of each line */
  changedAt: Record<number, number>;
  /** the saves in the air, per line */
  inFlight: Record<number, number>;
  /** the sequence number of the newest cart read applied so far */
  appliedFetch: number;
  /** the message of the last failure, shown in the status until the next change or refresh */
  failure: string | null;
}

type Action =
  | { type: 'changed'; id: number; quantity: number; seq: number }
  | { type: 'saved'; id: number }
  | { type: 'declined'; id: number; seq: number; message: string }
  | { type: 'loaded'; fetchId: number; latest: boolean; lines: CartLine[] }
  | { type: 'fetchFailed'; message: string }
  | { type: 'refreshStarted' }
  | { type: 'retried' };

const initial: State = {
  base: null,
  loadError: null,
  overrides: {},
  changedAt: {},
  inFlight: {},
  appliedFetch: 0,
  failure: null,
};

function settled(state: State, id: number): State {
  return { ...state, inFlight: { ...state.inFlight, [id]: (state.inFlight[id] ?? 0) - 1 } };
}

/** the overrides a cart read taken at `fetchId` confirms: those with no save in the air and no change after it */
function unconfirmed(state: State, fetchId: number): Record<number, number> {
  const kept: Record<number, number> = {};
  for (const [key, quantity] of Object.entries(state.overrides)) {
    const id = Number(key);
    const confirmed = (state.inFlight[id] ?? 0) === 0 && state.changedAt[id] < fetchId;
    if (!confirmed) kept[id] = quantity;
  }
  return kept;
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'changed':
      return {
        ...state,
        overrides: { ...state.overrides, [action.id]: action.quantity },
        changedAt: { ...state.changedAt, [action.id]: action.seq },
        inFlight: { ...state.inFlight, [action.id]: (state.inFlight[action.id] ?? 0) + 1 },
        failure: null,
      };
    case 'saved':
      return settled(state, action.id);
    case 'declined': {
      const overrides = { ...state.overrides };
      // only the newest change of a line goes back to what the server last gave
      if (state.changedAt[action.id] === action.seq) delete overrides[action.id];
      return { ...settled(state, action.id), overrides, failure: `could not save: ${action.message}` };
    }
    case 'loaded': {
      if (action.fetchId <= state.appliedFetch) return state;
      return {
        ...state,
        base: action.lines,
        loadError: null,
        appliedFetch: action.fetchId,
        overrides: action.latest ? unconfirmed(state, action.fetchId) : state.overrides,
      };
    }
    case 'fetchFailed':
      if (state.base === null) return { ...state, loadError: action.message };
      return { ...state, failure: `could not refresh: ${action.message}` };
    case 'refreshStarted':
      return { ...state, failure: null };
    case 'retried':
      return { ...state, loadError: null, failure: null };
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** the lines as the user sees them: the chosen quantities over the server's, without the lines at 0 */
function visibleLines(state: State): CartLine[] {
  return (state.base ?? [])
    .map((line) => ({ ...line, quantity: state.overrides[line.id] ?? line.quantity }))
    .filter((line) => line.quantity > 0);
}

const cents = (price: number): number => Math.round(price * 100);
const money = (amount: number): string => `R${(amount / 100).toFixed(2)}`;

export default function App() {
  const [state, dispatch] = useReducer(reducer, initial);
  const seq = useRef(0);
  const latestFetch = useRef(0);
  const started = useRef(false);

  const load = useCallback(() => {
    const fetchId = ++seq.current;
    latestFetch.current = fetchId;
    fetchCart().then(
      (lines) => dispatch({ type: 'loaded', fetchId, latest: fetchId === latestFetch.current, lines }),
      (error: unknown) => {
        if (fetchId === latestFetch.current) dispatch({ type: 'fetchFailed', message: messageOf(error) });
      },
    );
  }, []);

  useEffect(() => {
    // StrictMode runs effects twice; the cart is asked for once
    if (started.current) return;
    started.current = true;
    load();
  }, [load]);

  const change = (line: CartLine, delta: number) => {
    const quantity = line.quantity + delta;
    if (quantity < 0) return;
    const changeSeq = ++seq.current;
    dispatch({ type: 'changed', id: line.id, quantity, seq: changeSeq });
    setQuantity(line.id, quantity).then(
      () => {
        dispatch({ type: 'saved', id: line.id });
        load();
      },
      (error: unknown) => dispatch({ type: 'declined', id: line.id, seq: changeSeq, message: messageOf(error) }),
    );
  };

  const refresh = () => {
    dispatch({ type: 'refreshStarted' });
    load();
  };

  const retry = () => {
    dispatch({ type: 'retried' });
    load();
  };

  const lines = visibleLines(state);
  const totalCents = lines.reduce((sum, line) => sum + cents(line.price) * line.quantity, 0);
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const saving = Object.values(state.inFlight).some((n) => n > 0);
  const status = saving ? 'saving' : (state.failure ?? '');

  let body: ReactNode;
  if (state.base === null) {
    body =
      state.loadError === null ? (
        <p>loading cart</p>
      ) : (
        <>
          <p>{`cart error: ${state.loadError}`}</p>
          <button data-testid="retry-cart" onClick={retry}>
            retry
          </button>
        </>
      );
  } else if (lines.length === 0) {
    body = <p>cart is empty</p>;
  } else {
    body = (
      <ul>
        {lines.map((line) => (
          <li key={line.id}>
            <span data-testid="line">{`${line.title} x${line.quantity} ${money(cents(line.price) * line.quantity)}`}</span>{' '}
            <button data-testid="more" onClick={() => change(line, 1)}>
              more
            </button>{' '}
            <button data-testid="less" onClick={() => change(line, -1)}>
              less
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">{body}</section>
      <p data-testid="total">{`Total: ${money(totalCents)}`}</p>
      <p data-testid="count">{`${count} ${count === 1 ? 'item' : 'items'}`}</p>
      <p data-testid="status">{status}</p>
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
    </main>
  );
}
