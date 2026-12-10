import { For, Match, Switch, onSettled } from "solid-js";
import { createCart } from "./cart";

const money = (n: number): string => `R${n.toFixed(2)}`;

export default function App() {
  const cart = createCart();

  onSettled(() => {
    cart.load();
  });

  return (
    <main>
      <h1>Cart</h1>
      <div data-testid="cart">
        <Switch>
          <Match when={cart.view().loaded}>
            <ul>
              <For each={cart.view().lines} keyed={(line) => line.id} fallback={<p>cart is empty</p>}>
                {(line) => (
                  <li>
                    <span data-testid="line">
                      {`${line().title} x${line().quantity} ${money(line().price * line().quantity)}`}
                    </span>{" "}
                    <button type="button" data-testid="more" onClick={() => cart.change(line().id, 1)}>
                      more
                    </button>{" "}
                    <button type="button" data-testid="less" onClick={() => cart.change(line().id, -1)}>
                      less
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Match>
          <Match when={cart.view().loadError !== null}>
            <p>cart error: {cart.view().loadError}</p>
            <button type="button" data-testid="retry-cart" onClick={() => cart.load()}>
              retry
            </button>
          </Match>
          <Match when={true}>
            <p>loading cart</p>
          </Match>
        </Switch>
      </div>
      <p data-testid="total">{`Total: ${money(cart.view().total)}`}</p>
      <p data-testid="count">{`${cart.view().count} ${cart.view().count === 1 ? "item" : "items"}`}</p>
      <p data-testid="status">{cart.view().status}</p>
      <button type="button" data-testid="refresh" onClick={() => cart.load()}>
        refresh
      </button>
    </main>
  );
}
