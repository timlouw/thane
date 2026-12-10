import { useEffect, useReducer, useRef } from 'react';
import { fetchCart, setQuantity } from './api.js';
import { initialState, money, reducer, shownLines } from './cartState';

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const fetchSeq = useRef(0);
  const clickToken = useRef(0);
  const started = useRef(false);

  /** asks for the cart; returns the sequence number of this read */
  function readCart(): number {
    fetchSeq.current += 1;
    const seq = fetchSeq.current;
    dispatch({ type: 'fetchStart' });
    fetchCart().then(
      (cart) => dispatch({ type: 'fetchOk', seq, cart }),
      (e: unknown) => dispatch({ type: 'fetchFail', seq, message: messageOf(e) }),
    );
    return seq;
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    fetchSeq.current += 1;
    const seq = fetchSeq.current;
    fetchCart().then(
      (cart) => dispatch({ type: 'fetchOk', seq, cart }),
      (e: unknown) => dispatch({ type: 'fetchFail', seq, message: messageOf(e) }),
    );
  }, []);

  function change(id: number, quantity: number) {
    clickToken.current += 1;
    const token = clickToken.current;
    dispatch({ type: 'change', id, quantity, token });
    setQuantity(id, quantity).then(
      (saved) => {
        const seq = readCart();
        dispatch({ type: 'saveOk', id, token, quantity: saved.quantity, fetchSeq: seq });
      },
      (e: unknown) => dispatch({ type: 'saveFail', id, token, message: messageOf(e) }),
    );
  }

  const lines = shownLines(state);
  const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const status = state.saving > 0 ? 'saving' : (state.failure ?? '');

  let cart;
  if (state.base === null) {
    cart = state.loadError !== null ? (
      <>
        <p>cart error: {state.loadError}</p>
        <button type="button" data-testid="retry-cart" onClick={() => readCart()}>
          retry
        </button>
      </>
    ) : (
      <p>loading cart</p>
    );
  } else if (lines.length === 0) {
    cart = <p>cart is empty</p>;
  } else {
    cart = (
      <ul>
        {lines.map((line) => (
          <li key={line.id}>
            <span data-testid="line">
              {line.title} x{line.quantity} {money(line.price * line.quantity)}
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
      <section data-testid="cart">{cart}</section>
      <p data-testid="total">Total: {money(total)}</p>
      <p data-testid="count">
        {count} {count === 1 ? 'item' : 'items'}
      </p>
      <p data-testid="status">{status}</p>
      <button type="button" data-testid="refresh" onClick={() => readCart()}>
        refresh
      </button>
    </main>
  );
}
