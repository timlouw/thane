import { For, Match, Switch } from 'solid-js';
import { createCart } from './cart';

const price = (amount: number) => `R${amount.toFixed(2)}`;

export default function App() {
  const cart = createCart();
  const total = () => cart.view().lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const count = () => cart.view().lines.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <main>
      <div data-testid="cart">
        <Switch>
          <Match when={cart.view().loadError !== null}>
            <p>cart error: {cart.view().loadError}</p>
            <button data-testid="retry-cart" onClick={() => cart.retry()}>
              retry
            </button>
          </Match>
          <Match when={!cart.view().loaded}>
            <p>loading cart</p>
          </Match>
          <Match when={cart.view().lines.length === 0}>
            <p>cart is empty</p>
          </Match>
          <Match when={cart.view().lines.length > 0}>
            <ul>
              <For each={cart.view().lines} keyed={(line) => line.id}>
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
          </Match>
        </Switch>
      </div>
      <p data-testid="status">{cart.view().status}</p>
      <p data-testid="total">{`Total: ${price(total())}`}</p>
      <p data-testid="count">{`${count()} ${count() === 1 ? 'item' : 'items'}`}</p>
      <button data-testid="refresh" onClick={() => cart.refresh()}>
        refresh
      </button>
    </main>
  );
}
