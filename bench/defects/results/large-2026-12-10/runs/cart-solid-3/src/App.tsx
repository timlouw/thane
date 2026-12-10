import { createSignal, createMemo, For, Show, onSettled } from "solid-js";
import { fetchCart, setQuantity, type CartLine } from "./api.js";

type Phase = "loading" | "error" | "ready";

/** The latest change the user made to a line, still waiting for the cart read that follows its save. */
interface Pending {
  seq: number;
  quantity: number;
  /** the number of the cart read that settles this change, once its save was accepted */
  readAfter: number | null;
}

const money = (n: number) => `R${(Math.round(n * 100) / 100).toFixed(2)}`;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export default function App() {
  // The model the logic decides on: plain values, so a decision never reads a write that has not landed yet.
  let serverLines: CartLine[] = [];
  const serverQty = new Map<number, number>();
  /** the cart-read number after which a save answer gave the line's quantity */
  const serverStamp = new Map<number, number>();
  const pending = new Map<number, Pending>();
  const lastAnswered = new Map<number, number>();
  let seq = 0;
  let savesInAir = 0;
  let readNo = 0;
  let appliedRead = 0;
  let loaded = false;
  let failure = "";
  let loadError = "";

  // What the page shows.
  const [lines, setLines] = createSignal<CartLine[]>([]);
  const [phase, setPhase] = createSignal<Phase>("loading");
  const [cartError, setCartError] = createSignal("");
  const [status, setStatus] = createSignal("");

  const shownQty = (id: number, fallback: number) =>
    pending.get(id)?.quantity ?? serverQty.get(id) ?? fallback;

  function publish() {
    setLines(
      serverLines
        .map((line) => ({ ...line, quantity: shownQty(line.id, line.quantity) }))
        .filter((line) => line.quantity > 0),
    );
    setPhase(loaded ? "ready" : loadError ? "error" : "loading");
    setCartError(loadError);
    setStatus(savesInAir > 0 ? "saving" : failure);
  }

  function read() {
    const no = ++readNo;
    if (loaded) failure = "";
    else loadError = "";
    publish();
    fetchCart().then(
      (answer) => {
        if (no < appliedRead) return; // an older read than the one shown
        appliedRead = no;
        loaded = true;
        loadError = "";
        serverLines = answer;
        for (const line of answer) {
          if (no > (serverStamp.get(line.id) ?? 0)) serverQty.set(line.id, line.quantity);
        }
        for (const [id, p] of pending) {
          if (p.readAfter !== null && no >= p.readAfter) pending.delete(id);
        }
        publish();
      },
      (err: unknown) => {
        if (no < appliedRead) return;
        if (loaded) failure = `could not refresh: ${messageOf(err)}`;
        else if (no === readNo) loadError = messageOf(err);
        publish();
      },
    );
  }

  function change(id: number, delta: number) {
    const line = serverLines.find((l) => l.id === id);
    if (!line) return;
    const quantity = shownQty(id, line.quantity) + delta;
    if (quantity < 0) return;
    const s = ++seq;
    pending.set(id, { seq: s, quantity, readAfter: null });
    savesInAir++;
    failure = "";
    publish();
    setQuantity(id, quantity).then(
      (answer) => {
        savesInAir--;
        if (s > (lastAnswered.get(id) ?? 0)) {
          lastAnswered.set(id, s);
          serverQty.set(id, answer.quantity);
          serverStamp.set(id, readNo);
        }
        const p = pending.get(id);
        if (p && p.seq === s) p.readAfter = readNo + 1;
        read();
      },
      (err: unknown) => {
        savesInAir--;
        if (s > (lastAnswered.get(id) ?? 0)) lastAnswered.set(id, s);
        const p = pending.get(id);
        if (p && p.seq === s) pending.delete(id);
        failure = `could not save: ${messageOf(err)}`;
        publish();
      },
    );
  }

  onSettled(() => {
    read();
  });

  const total = createMemo(() => lines().reduce((sum, l) => sum + l.price * l.quantity, 0));
  const count = createMemo(() => lines().reduce((sum, l) => sum + l.quantity, 0));

  return (
    <main>
      <h1>Cart</h1>
      <section data-testid="cart">
        <Show when={phase() === "ready"} fallback={
          <Show when={phase() === "error"} fallback={<p>loading cart</p>}>
            <p>cart error: {cartError()}</p>
            <button data-testid="retry-cart" onClick={() => read()}>
              retry
            </button>
          </Show>
        }>
          <Show when={lines().length > 0} fallback={<p>cart is empty</p>}>
            <ul>
              <For each={lines()} keyed={(l) => l.id}>
                {(line) => (
                  <li>
                    <span data-testid="line">
                      {`${line().title} x${line().quantity} ${money(line().price * line().quantity)}`}
                    </span>{" "}
                    <button data-testid="more" onClick={() => change(line().id, 1)}>
                      more
                    </button>{" "}
                    <button data-testid="less" onClick={() => change(line().id, -1)}>
                      less
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </section>
      <p data-testid="total">{`Total: ${money(total())}`}</p>
      <p data-testid="count">{`${count()} ${count() === 1 ? "item" : "items"}`}</p>
      <p data-testid="status">{status()}</p>
      <button data-testid="refresh" onClick={() => read()}>
        refresh
      </button>
    </main>
  );
}
