import { For, Match, Show, Switch, onSettled } from 'solid-js';
import { createCart } from './cart';

const price = (amount: number) => `R${amount.toFixed(2)}`;

export default function App() {
  const cart = createCart();
  onSettled(() => {
    cart.load();
  });

  const total = () => cart.lines().reduce((sum, line) => sum + line.price * line.quantity, 0);
  const count = () => cart.lines().reduce((sum, line) => sum + line.quantity, 0);
  const errorMessage = () => {
    const phase = cart.phase();
    return phase.kind === 'error' ? phase.message : '';
  };

  return (
    <main>
      <div data-testid="cart">
        <Switch>
          <Match when={cart.phase().kind === 'loading'}>
            <p>loading cart</p>
          </Match>
          <Match when={cart.phase().kind === 'error'}>
            <p>cart error: {errorMessage()}</p>
            <button data-testid="retry-cart" onClick={() => cart.retry()}>
              retry
            </button>
          </Match>
          <Match when={cart.phase().kind === 'ready'}>
            <Show when={cart.lines().length > 0} fallback={<p>cart is empty</p>}>
              <ul>
                <For each={cart.lines()} keyed={(line) => line.id}>
                  {(line) => (
                    <li>
                      <span data-testid="line">
                        {`${line().title} x${line().quantity} ${price(line().price * line().quantity)}`}
                      </span>
                      <button data-testid="more" onClick={() => cart.change(line().id, 1)}>
                        more
                      </button>
                      <button data-testid="less" onClick={() => cart.change(line().id, -1)}>
                        less
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Match>
        </Switch>
      </div>
      <p data-testid="status">{cart.status()}</p>
      <p data-testid="total">{`Total: ${price(total())}`}</p>
      <p data-testid="count">{`${count()} ${count() === 1 ? 'item' : 'items'}`}</p>
      <button data-testid="refresh" onClick={() => cart.refresh()}>
        refresh
      </button>
    </main>
  );
}
