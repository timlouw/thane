// The naive cart: what a first try gives. It passes the checker and the visible tests, and has the defects the
// hidden tests look for: every answer from the server is shown when it arrives (a save's and a read's), a declined
// save puts back the cart as it was at the click, and the total and the count are state of their own, set when
// the server answers.
import { useEffect, useState } from 'react';
import { type CartLine, fetchCart, setQuantity } from './api.js';

const price = (amount: number): string => `R${amount.toFixed(2)}`;

export default function App() {
  const [lines, setLines] = useState<CartLine[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [total, setTotal] = useState(0);
  const [count, setCount] = useState(0);

  const show = (cart: CartLine[]) => {
    setLines(cart);
    setTotal(cart.reduce((sum, line) => sum + line.price * line.quantity, 0));
    setCount(cart.reduce((sum, line) => sum + line.quantity, 0));
  };

  const load = () => {
    fetchCart()
      .then(show)
      .catch((thrown: Error) => setLoadError(thrown.message));
  };

  useEffect(() => {
    fetchCart()
      .then((cart) => {
        setLines(cart);
        setTotal(cart.reduce((sum, line) => sum + line.price * line.quantity, 0));
        setCount(cart.reduce((sum, line) => sum + line.quantity, 0));
      })
      .catch((thrown: Error) => setLoadError(thrown.message));
  }, []);

  const change = async (id: number, quantity: number) => {
    if (lines === null) return;
    const before = lines;
    setLines(lines.map((line) => (line.id === id ? { ...line, quantity } : line)));
    setStatus('saving');
    try {
      const saved = await setQuantity(id, quantity);
      setLines((shown) =>
        (shown ?? []).map((line) => (line.id === saved.id ? { ...line, quantity: saved.quantity } : line)),
      );
      setStatus('');
      show(await fetchCart());
    } catch (thrown) {
      show(before);
      setStatus(`could not save: ${(thrown as Error).message}`);
    }
  };

  const refresh = () => {
    fetchCart()
      .then(show)
      .catch((thrown: Error) => setStatus(`could not refresh: ${thrown.message}`));
  };

  return (
    <main>
      <p data-testid="status">{status}</p>
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
      <section data-testid="cart">
        {loadError !== null ? (
          <p>
            cart error: {loadError}{' '}
            <button data-testid="retry-cart" onClick={load}>
              retry
            </button>
          </p>
        ) : lines === null ? (
          <p>loading cart</p>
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
