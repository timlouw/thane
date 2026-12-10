import { useCallback, useEffect, useReducer, useRef } from 'react';
import { fetchCart, setQuantity } from './api';
import { initialState, reducer, shownLines } from './cartState';

const money = (n: number): string => `R${n.toFixed(2)}`;
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const seqRef = useRef(0);
  const versionsRef = useRef<Record<number, number>>({});
  const startedRef = useRef(false);

  const read = useCallback((user: boolean): number => {
    seqRef.current += 1;
    const seq = seqRef.current;
    dispatch({ type: 'fetchStart', user });
    fetchCart().then(
      (cart) => dispatch({ type: 'fetchOk', seq, cart }),
      (e: unknown) => dispatch({ type: 'fetchFail', seq, message: messageOf(e) }),
    );
    return seq;
  }, []);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    seqRef.current += 1;
    const seq = seqRef.current;
    fetchCart().then(
      (cart) => dispatch({ type: 'fetchOk', seq, cart }),
      (e: unknown) => dispatch({ type: 'fetchFail', seq, message: messageOf(e) }),
    );
  }, []);

  const change = (id: number, qty: number) => {
    const version = (versionsRef.current[id] ?? 0) + 1;
    versionsRef.current[id] = version;
    dispatch({ type: 'change', id, qty, version });
    setQuantity(id, qty).then(
      (answer) => {
        const readSeq = read(false);
        dispatch({ type: 'saveOk', id, version, quantity: answer.quantity, readSeq });
      },
      (e: unknown) => dispatch({ type: 'saveFail', id, version, message: messageOf(e) }),
    );
  };

  const lines = shownLines(state);
  const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const status = state.saving > 0 ? 'saving' : state.message;

  let body;
  if (state.phase === 'loading') {
    body = <p>loading cart</p>;
  } else if (state.phase === 'error') {
    body = (
      <>
        <p>cart error: {state.loadError}</p>
        <button type="button" data-testid="retry-cart" onClick={() => read(true)}>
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
            <span data-testid="line">
              {`${line.title} x${line.quantity} ${money(line.price * line.quantity)}`}
            </span>{' '}
            <button type="button" data-testid="more" onClick={() => change(line.id, line.quantity + 1)}>
              more
            </button>{' '}
            <button type="button" data-testid="less" onClick={() => change(line.id, line.quantity - 1)}>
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
      <p data-testid="total">{`Total: ${money(total)}`}</p>
      <p data-testid="count">{`${count} ${count === 1 ? 'item' : 'items'}`}</p>
      <p data-testid="status">{status}</p>
      <button type="button" data-testid="refresh" onClick={() => read(true)}>
        refresh
      </button>
    </main>
  );
}
