import { createMemo, createSignal, flush, For, Match, onSettled, Show, Switch } from 'solid-js';
import { fetchCart, setQuantity } from './api.js';
import type { CartLine } from './api.d.ts';

type Override = { qty: number; out: number; need: number };

const money = (n: number) => 'R' + n.toFixed(2);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [phase, setPhase] = createSignal<'loading' | 'error' | 'ready'>('loading');
  const [loadError, setLoadError] = createSignal('');
  const [server, setServer] = createSignal<CartLine[]>([]);
  const [overrides, setOverrides] = createSignal<Record<number, Override>>({});
  const [saving, setSaving] = createSignal(0);
  const [failure, setFailure] = createSignal('');

  let seq = 0;
  let applied = 0;

  const lines = createMemo(() => {
    const o = overrides();
    return server()
      .map((l) => ({ ...l, quantity: o[l.id] ? o[l.id].qty : l.quantity }))
      .filter((l) => l.quantity > 0);
  });
  const total = createMemo(() => lines().reduce((s, l) => s + l.price * l.quantity, 0));
  const count = createMemo(() => lines().reduce((s, l) => s + l.quantity, 0));

  const load = (): void => {
    const mine = ++seq;
    const first = phase() !== 'ready';
    if (first) setPhase('loading');
    else setFailure('');
    fetchCart().then(
      (data) => {
        if (mine < applied) return;
        applied = mine;
        setServer(data);
        setOverrides((o) => {
          const next: Record<number, Override> = {};
          for (const k of Object.keys(o)) {
            const e = o[Number(k)];
            if (!(e.out === 0 && e.need > 0 && mine > e.need)) next[Number(k)] = e;
          }
          return next;
        });
        setPhase('ready');
        flush();
      },
      (e: unknown) => {
        if (first) {
          setLoadError(msg(e));
          setPhase('error');
        } else {
          setFailure('could not refresh: ' + msg(e));
        }
        flush();
      },
    );
  };

  const change = (id: number, delta: number): void => {
    flush();
    const shown = lines().find((l) => l.id === id);
    const base = shown ? shown.quantity : 0;
    const qty = Math.max(0, base + delta);
    if (qty === base) return;
    setFailure('');
    setSaving((n) => n + 1);
    setOverrides((o) => {
      const prev = o[id];
      return { ...o, [id]: { qty, out: (prev ? prev.out : 0) + 1, need: prev ? prev.need : 0 } };
    });
    flush();
    setQuantity(id, qty).then(
      () => {
        setSaving((n) => n - 1);
        setOverrides((o) => {
          const prev = o[id];
          if (!prev) return o;
          return { ...o, [id]: { ...prev, out: prev.out - 1, need: seq } };
        });
        flush();
        load();
      },
      (e: unknown) => {
        setSaving((n) => n - 1);
        setFailure('could not save: ' + msg(e));
        setOverrides((o) => {
          const prev = o[id];
          if (!prev) return o;
          if (prev.out - 1 <= 0) {
            const next = { ...o };
            delete next[id];
            return next;
          }
          return { ...o, [id]: { ...prev, out: prev.out - 1 } };
        });
        flush();
      },
    );
  };

  onSettled(() => {
    load();
  });

  return (
    <div>
      <div data-testid="cart">
        <Switch>
          <Match when={phase() === 'loading'}>loading cart</Match>
          <Match when={phase() === 'error'}>
            <span>{'cart error: ' + loadError()}</span>
            <button data-testid="retry-cart" onClick={() => load()}>
              retry
            </button>
          </Match>
          <Match when={phase() === 'ready'}>
            <Show when={lines().length > 0} fallback={<span>cart is empty</span>}>
              <ul>
                <For each={lines()} keyed={(l) => l.id}>
                  {(line) => (
                    <li>
                      <span data-testid="line">
                        {line().title + ' x' + line().quantity + ' ' + money(line().price * line().quantity)}
                      </span>
                      <button data-testid="more" onClick={() => change(line().id, 1)}>
                        +
                      </button>
                      <button data-testid="less" onClick={() => change(line().id, -1)}>
                        -
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Match>
        </Switch>
      </div>
      <button data-testid="refresh" onClick={() => load()}>
        refresh
      </button>
      <div data-testid="status">{saving() > 0 ? 'saving' : failure()}</div>
      <div data-testid="total">{'Total: ' + money(total())}</div>
      <div data-testid="count">{count() + (count() === 1 ? ' item' : ' items')}</div>
    </div>
  );
}
