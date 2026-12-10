import { createMemo, createSignal, For, onSettled } from "solid-js";
import { fetchCart, setQuantity } from "./api.js";

type Product = { id: number; title: string; price: number };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const money = (cents: number) => `R${(cents / 100).toFixed(2)}`;

export default function App() {
  // The cart's state lives in plain variables that event handlers and answers change; `touch` then tells the
  // view to read them again. A change shows as soon as the page next settles, before any answer arrives.
  const [version, setVersion] = createSignal(0);
  const touch = () => setVersion(n => n + 1);

  let products: Product[] = []; // the products of the last cart read that was applied
  let loaded = false; // an answer has been shown
  let loadError: string | null = null; // the first load's failure; null while it is loading or after it worked
  let failure = ""; // the last declined save or failed refresh, shown in the status
  let inAir = 0; // saves still waiting for an answer
  let saveCount = 0; // numbers the saves in the order the user made them
  let readCount = 0; // only the newest cart read may apply its answer
  const serverQty = new Map<number, number>(); // the quantity the server last gave for each line
  const chosen = new Map<number, number>(); // the user's latest choice for a line, until its latest save settles
  const latestSave = new Map<number, number>(); // per line: the number of its latest save
  const acceptedSave = new Map<number, number>(); // per line: the number of the newest save the server accepted

  const qtyOf = (id: number) => chosen.get(id) ?? serverQty.get(id) ?? 0;

  function readCart() {
    const seq = ++readCount;
    fetchCart().then(
      lines => {
        if (seq !== readCount) return;
        products = lines.map(({ id, title, price }) => ({ id, title, price }));
        for (const line of lines) serverQty.set(line.id, line.quantity);
        loaded = true;
        loadError = null;
        touch();
      },
      error => {
        if (seq !== readCount) return;
        if (loaded) failure = `could not refresh: ${message(error)}`;
        else loadError = message(error);
        touch();
      }
    );
  }

  function change(id: number, step: number) {
    const next = qtyOf(id) + step;
    const seq = ++saveCount;
    chosen.set(id, next);
    latestSave.set(id, seq);
    failure = "";
    inAir += 1;
    touch();
    setQuantity(id, next).then(
      saved => {
        inAir -= 1;
        if ((acceptedSave.get(id) ?? 0) < seq) {
          acceptedSave.set(id, seq);
          serverQty.set(id, saved.quantity);
        }
        if (latestSave.get(id) === seq) chosen.delete(id);
        readCart();
        touch();
      },
      error => {
        inAir -= 1;
        if (latestSave.get(id) === seq) chosen.delete(id);
        failure = `could not save: ${message(error)}`;
        touch();
      }
    );
  }

  const refresh = () => {
    failure = "";
    readCart();
    touch();
  };

  const retry = () => {
    loadError = null;
    readCart();
    touch();
  };

  const view = createMemo(() => {
    version();
    const lines = products
      .map(p => {
        const quantity = qtyOf(p.id);
        const cents = Math.round(p.price * 100) * quantity;
        return { id: p.id, title: p.title, quantity, cents };
      })
      .filter(line => line.quantity > 0)
      .map(line => ({ ...line, label: `${line.title} x${line.quantity} ${money(line.cents)}` }));
    const total = lines.reduce((sum, line) => sum + line.cents, 0);
    const count = lines.reduce((sum, line) => sum + line.quantity, 0);
    const state = loaded ? "ready" : loadError === null ? "loading" : "error";
    return {
      state,
      error: loadError ?? "",
      lines,
      total: `Total: ${money(total)}`,
      count: `${count} ${count === 1 ? "item" : "items"}`,
      status: inAir > 0 ? "saving" : failure,
    };
  });

  onSettled(() => readCart());

  return (
    <main>
      <h1>Cart</h1>
      <div data-testid="cart">
        {view().state === "loading" && "loading cart"}
        {view().state === "error" && (
          <>
            <p>{`cart error: ${view().error}`}</p>
            <button data-testid="retry-cart" onClick={retry}>
              retry
            </button>
          </>
        )}
        {view().state === "ready" && view().lines.length === 0 && <p>cart is empty</p>}
        <ul>
          <For each={view().lines} keyed={line => line.id}>
            {line => (
              <li>
                <span data-testid="line">{line().label}</span>
                <button data-testid="less" onClick={() => change(line().id, -1)}>
                  less
                </button>
                <button data-testid="more" onClick={() => change(line().id, 1)}>
                  more
                </button>
              </li>
            )}
          </For>
        </ul>
      </div>
      <p data-testid="total">{view().total}</p>
      <p data-testid="count">{view().count}</p>
      <p data-testid="status">{view().status}</p>
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
    </main>
  );
}
