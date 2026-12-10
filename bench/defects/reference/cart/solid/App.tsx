// The reference cart in Solid 2.0. `server` is the cart as the server last gave it, and `cart` is the cart as it
// shows: an optimistic store over `server` in which a change writes the quantity the user chose. That guess stands
// until the action that made it is over, the cart read after its save included, and then the store shows `server`
// again. Changes of one line that overlap are over together, so the latest choice stands until the last answer.
import {
  action,
  createMemo,
  createOptimisticStore,
  createSignal,
  Errored,
  For,
  isPending,
  Loading,
  onFlush,
  Show,
} from 'solid-js';
import { type CartLine, fetchCart, setQuantity } from './api.js';

const price = (amount: number): string => `R${amount.toFixed(2)}`;
const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

function Sums(props: { lines: CartLine[] }) {
  const total = () => props.lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const count = () => props.lines.reduce((sum, line) => sum + line.quantity, 0);
  return (
    <>
      <p data-testid="total">Total: {price(total())}</p>
      <p data-testid="count">{count() === 1 ? '1 item' : `${count()} items`}</p>
    </>
  );
}

export default function App() {
  // The first read is the signal's own, so <Loading> and <Errored> show it. A later read is asked for by an action
  // and written here when it arrives: `refresh()` would put a read that fails in <Errored>, in place of the lines
  const [server, setServer] = createSignal(() => fetchCart());
  // `seedLoadingValue`: the store is the empty cart until the first answer, which is what the total and the count
  // show then. (Without it, a store whose first read failed stays blank when `server` is written afterwards.)
  const [cart, setCart] = createOptimisticStore(() => server(), [] as CartLine[], {
    key: 'id',
    seedLoadingValue: true,
  });
  const lines = createMemo(() => cart.filter((line) => line.quantity > 0));
  // The saves in the air, by line. Optimistic, so that a count is gone when its change is over. By line, because
  // actions that write the same key are over together: a declined save must not wait for another line's answers
  const [saves, setSaves] = createOptimisticStore<Record<number, number>>({});
  const [failure, setFailure] = createSignal('');
  // What an action writes is held until the action is over, and the line's other changes with it. The status
  // does not wait for that: onFlush lands the write now
  const report = (text: string): void => onFlush(() => setFailure(text));

  function* read(): Generator<Promise<CartLine[]>, void, CartLine[]> {
    try {
      setServer(yield fetchCart());
    } catch (thrown) {
      report(`could not refresh: ${message(thrown)}`);
    }
  }
  const reload = action(function* () {
    report('');
    yield* read();
  });
  const change = action(function* (id: number, quantity: number) {
    report('');
    setSaves((air) => {
      air[id] = (air[id] ?? 0) + 1;
    });
    setCart((all) => {
      const line = all.find((one) => one.id === id);
      if (line) line.quantity = quantity;
    });
    try {
      yield setQuantity(id, quantity);
    } catch (thrown) {
      report(`could not save: ${message(thrown)}`);
      return;
    } finally {
      // The save has answered, but the action goes on to the read (and to the end of the line's other changes)
      setSaves((air) => {
        air[id]! -= 1;
      });
    }
    // The server has this quantity now: the line keeps it if the read that follows fails
    setServer((all) => all.map((line) => (line.id === id ? { ...line, quantity } : line)));
    yield* read();
  });

  return (
    <main>
      <p data-testid="status">{Object.values(saves).some((count) => count > 0) ? 'saving' : failure()}</p>
      <button data-testid="refresh" onClick={() => reload()}>
        refresh
      </button>
      <section data-testid="cart">
        {/* `on`: after a retry <Errored> keeps the error up until the answer. This shows the fallback meanwhile */}
        <Loading on={isPending(() => server())} fallback={<p>loading cart</p>}>
          <Errored
            fallback={(error, reset) => (
              <p>
                cart error: {message(error())}{' '}
                <button data-testid="retry-cart" onClick={reset}>
                  retry
                </button>
              </p>
            )}
          >
            {/* The store does not wait for the first answer (it has its seed): this read of `server` does */}
            <Show when={server()}>
              <ul>
                <For each={lines()} fallback={<p>cart is empty</p>}>
                  {(line) => (
                    <li>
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
                  )}
                </For>
              </ul>
            </Show>
          </Errored>
        </Loading>
      </section>
      {/* The fallback takes the error so that a development build does not log it: the cart shows it */}
      <Errored fallback={(_error) => <Sums lines={[]} />}>
        <Sums lines={lines()} />
      </Errored>
    </main>
  );
}
