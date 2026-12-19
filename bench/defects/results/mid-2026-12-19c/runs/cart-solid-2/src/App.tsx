import { createSignal, createMemo, For, Show, onSettled } from "solid-js";
import { fetchCart, setQuantity } from "./api.js";
import type { CartLine } from "./api.d.ts";

type Phase = "loading" | "error" | "ready";

const money = (n: number) => "R" + n.toFixed(2);

export default function App() {
  const [phase, setPhase] = createSignal<Phase>("loading");
  const [loadError, setLoadError] = createSignal("");
  const [server, setServer] = createSignal<CartLine[]>([]);
  const [overrides, setOverrides] = createSignal<Record<number, number>>({});
  const [saving, setSaving] = createSignal(0);
  const [failure, setFailure] = createSignal("");

  // Non-reactive mirrors so logic never reads stale queued signal values.
  let serverNow: CartLine[] = [];
  let over: Record<number, number> = {};
  const inflight: Record<number, number> = {};
  const changeSeq: Record<number, number> = {};
  let savesInAir = 0;
  let fetchSeq = 0;
  let appliedSeq = 0;
  let seqCounter = 0;

  const publishOver = () => setOverrides({ ...over });

  const shownQty = (l: CartLine) => (l.id in over ? over[l.id] : l.quantity);

  const lines = createMemo(() => {
    const o = overrides();
    return server()
      .map((l) => ({ ...l, quantity: l.id in o ? o[l.id] : l.quantity }))
      .filter((l) => l.quantity > 0);
  });
  const total = createMemo(() => lines().reduce((s, l) => s + l.price * l.quantity, 0));
  const count = createMemo(() => lines().reduce((s, l) => s + l.quantity, 0));
  const ids = createMemo(() => lines().map((l) => l.id));
  const lineOf = (id: number) => lines().find((l) => l.id === id);

  const load = (initial: boolean) => {
    const seq = ++fetchSeq;
    // Lines whose saves are all answered at the start of this read.
    const settled: Record<number, number> = {};
    for (const idStr of Object.keys(over)) {
      const id = Number(idStr);
      if (!inflight[id]) settled[id] = changeSeq[id];
    }
    if (initial) {
      setPhase("loading");
    }
    setFailure("");
    fetchCart().then(
      (data) => {
        if (seq < appliedSeq) return;
        appliedSeq = seq;
        serverNow = data;
        setServer(data);
        for (const idStr of Object.keys(settled)) {
          const id = Number(idStr);
          if (!inflight[id] && changeSeq[id] === settled[id]) delete over[id];
        }
        publishOver();
        setPhase("ready");
      },
      (err: unknown) => {
        if (seq < appliedSeq) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (phase() === "ready" && !initial) {
          setFailure("could not refresh: " + msg);
        } else {
          setLoadError(msg);
          setPhase("error");
        }
      },
    );
  };

  const change = (id: number, delta: number) => {
    const line = serverNow.find((l) => l.id === id);
    if (!line) return;
    const next = Math.max(0, shownQty(line) + delta);
    if (next === shownQty(line)) return;
    over[id] = next;
    changeSeq[id] = (changeSeq[id] ?? 0) + ++seqCounter;
    inflight[id] = (inflight[id] ?? 0) + 1;
    savesInAir++;
    publishOver();
    setSaving(savesInAir);
    setFailure("");
    setQuantity(id, next).then(
      () => {
        inflight[id]--;
        savesInAir--;
        setSaving(savesInAir);
        load(false);
      },
      (err: unknown) => {
        inflight[id]--;
        savesInAir--;
        setSaving(savesInAir);
        if (!inflight[id]) {
          delete over[id];
          publishOver();
        }
        setFailure("could not save: " + (err instanceof Error ? err.message : String(err)));
      },
    );
  };

  onSettled(() => {
    load(true);
  });

  const status = () => (saving() > 0 ? "saving" : failure());

  return (
    <div>
      <div data-testid="cart">
        <Show when={phase() === "ready"} fallback={
          <Show when={phase() === "error"} fallback={<p>loading cart</p>}>
            <p>cart error: {loadError()}</p>
            <button data-testid="retry-cart" onClick={() => load(true)}>retry</button>
          </Show>
        }>
          <Show when={lines().length > 0} fallback={<p>cart is empty</p>}>
            <ul>
              <For each={ids()}>
                {(id) => (
                  <li>
                    <span data-testid="line">
                      {(() => {
                        const l = lineOf(id);
                        return l ? `${l.title} x${l.quantity} ${money(l.price * l.quantity)}` : "";
                      })()}
                    </span>
                    <button data-testid="more" onClick={() => change(id, 1)}>more</button>
                    <button data-testid="less" onClick={() => change(id, -1)}>less</button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </div>
      <div data-testid="status">{status()}</div>
      <div data-testid="total">Total: {money(total())}</div>
      <div data-testid="count">{count()} {count() === 1 ? "item" : "items"}</div>
      <button data-testid="refresh" onClick={() => load(phase() !== "ready")}>refresh</button>
    </div>
  );
}
