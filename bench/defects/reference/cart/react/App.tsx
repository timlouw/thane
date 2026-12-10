// The reference cart in React 19: one reducer, no library. What the server last said (`server`) is kept apart from
// what the user chose (`chosen`, by line): a chosen quantity shows over the server's until every save of the line
// has answered and the cart read after the last of them has arrived, so no answer in between can replace it.
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { type CartLine, fetchCart, setQuantity } from './api.js';

type Chosen = {
  quantity: number;
  /** saves of this line that have not answered */
  inAir: number;
  /** the quantity of the last save the server accepted, when there is one */
  accepted: number | null;
  /** the read that must arrive before the server's quantity shows again */
  awaits: number | null;
};

type State = {
  first: 'loading' | 'failed' | 'done';
  firstMessage: string;
  server: CartLine[];
  chosen: Record<number, Chosen>;
  /** the message of the last failure, until the next change or refresh starts */
  failure: string;
  /** the newest read that has been shown */
  shownRead: number;
};

type Event =
  | { type: 'read'; read: number; lines: CartLine[] }
  | { type: 'readFailed'; message: string; first: boolean }
  | { type: 'retry' }
  | { type: 'refresh' }
  | { type: 'change'; id: number; quantity: number }
  | { type: 'accepted'; id: number; quantity: number; read: number }
  | { type: 'declined'; id: number; message: string };

const START: State = { first: 'loading', firstMessage: '', server: [], chosen: {}, failure: '', shownRead: 0 };

function reduce(state: State, event: Event): State {
  switch (event.type) {
    case 'read': {
      if (event.read <= state.shownRead) return state;
      const chosen: Record<number, Chosen> = {};
      for (const [id, line] of Object.entries(state.chosen)) {
        const settled = line.inAir === 0 && line.awaits !== null && line.awaits <= event.read;
        if (!settled) chosen[Number(id)] = line;
      }
      return { ...state, first: 'done', server: event.lines, chosen, shownRead: event.read };
    }
    case 'readFailed':
      return event.first
        ? { ...state, first: 'failed', firstMessage: event.message }
        : { ...state, failure: `could not refresh: ${event.message}` };
    case 'retry':
      return { ...state, first: 'loading' };
    case 'refresh':
      return { ...state, failure: '' };
    case 'change': {
      const before = state.chosen[event.id];
      const line: Chosen = {
        quantity: event.quantity,
        inAir: (before?.inAir ?? 0) + 1,
        accepted: before?.accepted ?? null,
        awaits: before?.awaits ?? null,
      };
      return { ...state, failure: '', chosen: { ...state.chosen, [event.id]: line } };
    }
    case 'accepted': {
      const before = state.chosen[event.id];
      if (before === undefined) return state;
      const line: Chosen = { ...before, inAir: before.inAir - 1, accepted: event.quantity, awaits: event.read };
      return { ...state, chosen: { ...state.chosen, [event.id]: line } };
    }
    case 'declined': {
      const before = state.chosen[event.id];
      const failure = `could not save: ${event.message}`;
      if (before === undefined) return { ...state, failure };
      const chosen = { ...state.chosen };
      if (before.inAir > 1) chosen[event.id] = { ...before, inAir: before.inAir - 1 };
      else if (before.accepted !== null) chosen[event.id] = { ...before, inAir: 0, quantity: before.accepted };
      else delete chosen[event.id];
      return { ...state, failure, chosen };
    }
  }
}

const price = (amount: number): string => `R${amount.toFixed(2)}`;

export default function App() {
  const [state, dispatch] = useReducer(reduce, START);
  const reads = useRef(0);

  const read = useCallback((first: boolean): number => {
    const mine = ++reads.current;
    fetchCart().then(
      (lines) => dispatch({ type: 'read', read: mine, lines }),
      (thrown: Error) => dispatch({ type: 'readFailed', message: thrown.message, first }),
    );
    return mine;
  }, []);

  useEffect(() => {
    read(true);
  }, [read]);

  const change = (id: number, quantity: number): void => {
    dispatch({ type: 'change', id, quantity });
    setQuantity(id, quantity).then(
      () => dispatch({ type: 'accepted', id, quantity, read: read(false) }),
      (thrown: Error) => dispatch({ type: 'declined', id, message: thrown.message }),
    );
  };

  const lines = state.server
    .map((line) => ({ ...line, quantity: state.chosen[line.id]?.quantity ?? line.quantity }))
    .filter((line) => line.quantity > 0);
  const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const saving = Object.values(state.chosen).some((line) => line.inAir > 0);

  return (
    <main>
      <p data-testid="status">{saving ? 'saving' : state.failure}</p>
      <button
        data-testid="refresh"
        onClick={() => {
          dispatch({ type: 'refresh' });
          read(false);
        }}
      >
        refresh
      </button>
      <section data-testid="cart">
        {state.first === 'loading' ? (
          <p>loading cart</p>
        ) : state.first === 'failed' ? (
          <p>
            cart error: {state.firstMessage}{' '}
            <button
              data-testid="retry-cart"
              onClick={() => {
                dispatch({ type: 'retry' });
                read(true);
              }}
            >
              retry
            </button>
          </p>
        ) : lines.length === 0 ? (
          <p>cart is empty</p>
        ) : (
          <ul>
            {lines.map((line) => (
              <li key={line.id}>
                <span data-testid="line">
                  {line.title} x{line.quantity} {price(line.price * line.quantity)}
                </span>{' '}
                <button data-testid="more" onClick={() => change(line.id, line.quantity + 1)}>
                  +
                </button>
                <button data-testid="less" onClick={() => change(line.id, line.quantity - 1)}>
                  -
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p data-testid="total">Total: {price(total)}</p>
      <p data-testid="count">{count === 1 ? '1 item' : `${count} items`}</p>
    </main>
  );
}
