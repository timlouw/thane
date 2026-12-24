import { useCallback, useEffect, useReducer, useRef } from 'react';
import { fetchCart, setQuantity } from './api.js';
import { initialState, reducer } from './cart';

const price = (amount: number) => `R${amount.toFixed(2)}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const reads = useRef(0);
  const saves = useRef(0);
  const started = useRef(false);

  /** Asks for the cart and returns the number of this read. */
  const read = useCallback(() => {
    const seq = ++reads.current;
    fetchCart().then(
      (lines) => dispatch({ type: 'read', seq, lines }),
      (error: unknown) => dispatch({ type: 'readFailed', message: messageOf(error) }),
    );
    return seq;
  }, []);

  useEffect(() => {
    // StrictMode runs effects twice; the page asks once.
    if (started.current) return;
    started.current = true;
    read();
  }, [read]);

  const change = (id: number, quantity: number) => {
    const save = ++saves.current;
    dispatch({ type: 'change', id, quantity, save });
    setQuantity(id, quantity).then(
      (answer) => {
        dispatch({ type: 'reread' });
        const barrier = read();
        dispatch({ type: 'accepted', id, quantity: answer.quantity, save, barrier });
      },
      (error: unknown) => dispatch({ type: 'declined', id, save, message: messageOf(error) }),
    );
  };

  const retry = () => {
    dispatch({ type: 'retry' });
    read();
  };

  const refresh = () => {
    dispatch({ type: 'refresh' });
    read();
  };

  const lines = (state.server ?? [])
    .map((line) => ({ ...line, quantity: state.edits[line.id]?.choice ?? line.quantity }))
    .filter((line) => line.quantity > 0);
  const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const saving = Object.values(state.edits).some((edit) => edit.inAir > 0);
  const failure = state.failure
    ? `could not ${state.failure.kind}: ${state.failure.message}`
    : '';

  return (
    <main>
      <div data-testid="cart">
        {state.server === null ? (
          state.loadError === null ? (
            <p>loading cart</p>
          ) : (
            <>
              <p>cart error: {state.loadError}</p>
              <button data-testid="retry-cart" onClick={retry}>
                Retry
              </button>
            </>
          )
        ) : lines.length === 0 ? (
          <p>cart is empty</p>
        ) : (
          <ul>
            {lines.map((line) => (
              <li key={line.id}>
                <span data-testid="line">
                  {line.title} x{line.quantity} {price(line.price * line.quantity)}
                </span>
                <button data-testid="more" onClick={() => change(line.id, line.quantity + 1)}>
                  More
                </button>
                <button data-testid="less" onClick={() => change(line.id, line.quantity - 1)}>
                  Less
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p data-testid="total">Total: {price(total)}</p>
      <p data-testid="count">
        {count} {count === 1 ? 'item' : 'items'}
      </p>
      <p data-testid="status">{saving ? 'saving' : failure}</p>
      {state.server !== null && (
        <button data-testid="refresh" onClick={refresh}>
          Refresh
        </button>
      )}
    </main>
  );
}
