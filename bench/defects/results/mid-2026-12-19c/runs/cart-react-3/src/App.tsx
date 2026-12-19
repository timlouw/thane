import { useEffect, useRef, useState } from 'react';
import { fetchCart, setQuantity } from './api.js';
import type { CartLine } from './api.js';

type Override = { quantity: number; inflight: number; needSeq: number | null };

type State = {
  phase: 'loading' | 'error' | 'ready';
  error: string;
  lines: CartLine[];
  overrides: Record<number, Override>;
  inflight: number;
  failure: string;
  appliedSeq: number;
};

const initial: State = {
  phase: 'loading',
  error: '',
  lines: [],
  overrides: {},
  inflight: 0,
  failure: '',
  appliedSeq: 0,
};

function money(n: number): string {
  return 'R' + n.toFixed(2);
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function shown(s: State): CartLine[] {
  return s.lines
    .map((l) => {
      const o = s.overrides[l.id];
      return o ? { ...l, quantity: o.quantity } : l;
    })
    .filter((l) => l.quantity > 0);
}

export default function App() {
  const [state, setState] = useState<State>(initial);
  const ref = useRef<State>(initial);
  const seqRef = useRef(0);
  const started = useRef(false);

  const commit = (f: (s: State) => State) => {
    const next = f(ref.current);
    ref.current = next;
    setState(next);
  };

  const load = () => {
    seqRef.current += 1;
    const seq = seqRef.current;
    commit((s) => ({ ...s, failure: '', phase: s.phase === 'ready' ? 'ready' : 'loading' }));
    fetchCart().then(
      (data) => {
        commit((s) => {
          if (seq < s.appliedSeq) return s;
          const overrides: Record<number, Override> = {};
          for (const [k, o] of Object.entries(s.overrides)) {
            const done = o.inflight === 0 && o.needSeq !== null && seq >= o.needSeq;
            if (!done) overrides[Number(k)] = o;
          }
          return { ...s, phase: 'ready', lines: data, overrides, appliedSeq: seq };
        });
      },
      (e: unknown) => {
        commit((s) =>
          s.phase === 'ready'
            ? { ...s, failure: 'could not refresh: ' + message(e) }
            : { ...s, phase: 'error', error: message(e) },
        );
      },
    );
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const change = (id: number, delta: number) => {
    const s0 = ref.current;
    const line = shown(s0).find((l) => l.id === id);
    const base = line ? line.quantity : 0;
    const quantity = Math.max(0, base + delta);
    if (!line && delta < 0) return;
    commit((s) => {
      const o = s.overrides[id];
      return {
        ...s,
        failure: '',
        inflight: s.inflight + 1,
        overrides: {
          ...s.overrides,
          [id]: { quantity, inflight: (o ? o.inflight : 0) + 1, needSeq: o ? o.needSeq : null },
        },
      };
    });
    setQuantity(id, quantity).then(
      () => {
        seqRef.current += 1;
        const seq = seqRef.current;
        commit((s) => {
          const o = s.overrides[id];
          if (!o) return { ...s, inflight: s.inflight - 1 };
          return {
            ...s,
            inflight: s.inflight - 1,
            overrides: { ...s.overrides, [id]: { ...o, inflight: o.inflight - 1, needSeq: seq } },
          };
        });
        fetchCart().then(
          (data) => {
            commit((s) => {
              if (seq < s.appliedSeq) return s;
              const overrides: Record<number, Override> = {};
              for (const [k, ov] of Object.entries(s.overrides)) {
                const done = ov.inflight === 0 && ov.needSeq !== null && seq >= ov.needSeq;
                if (!done) overrides[Number(k)] = ov;
              }
              return { ...s, phase: 'ready', lines: data, overrides, appliedSeq: seq };
            });
          },
          (e: unknown) => {
            commit((s) => {
              // the refresh failed: stop holding the line for it
              const overrides: Record<number, Override> = {};
              for (const [k, ov] of Object.entries(s.overrides)) {
                const waiting = ov.inflight === 0 && ov.needSeq === seq;
                if (!waiting) overrides[Number(k)] = ov;
              }
              return { ...s, overrides, failure: 'could not refresh: ' + message(e) };
            });
          },
        );
      },
      (e: unknown) => {
        commit((s) => {
          const o = s.overrides[id];
          const overrides = { ...s.overrides };
          if (o) {
            if (o.inflight - 1 === 0 && o.needSeq === null) delete overrides[id];
            else overrides[id] = { ...o, inflight: o.inflight - 1 };
          }
          return { ...s, inflight: s.inflight - 1, overrides, failure: 'could not save: ' + message(e) };
        });
      },
    );
  };

  const lines = shown(state);
  const total = lines.reduce((t, l) => t + l.price * l.quantity, 0);
  const count = lines.reduce((t, l) => t + l.quantity, 0);
  const status = state.inflight > 0 ? 'saving' : state.failure;

  let cart;
  if (state.phase === 'loading') cart = 'loading cart';
  else if (state.phase === 'error') cart = 'cart error: ' + state.error;
  else if (lines.length === 0) cart = 'cart is empty';
  else
    cart = (
      <ul>
        {lines.map((l) => (
          <li key={l.id}>
            <span data-testid="line">{`${l.title} x${l.quantity} ${money(l.price * l.quantity)}`}</span>
            <button data-testid="more" onClick={() => change(l.id, 1)}>
              +
            </button>
            <button data-testid="less" onClick={() => change(l.id, -1)}>
              -
            </button>
          </li>
        ))}
      </ul>
    );

  return (
    <div>
      <div data-testid="cart">{cart}</div>
      {state.phase === 'error' && (
        <button data-testid="retry-cart" onClick={load}>
          Retry
        </button>
      )}
      <button data-testid="refresh" onClick={load}>
        Refresh
      </button>
      <div data-testid="status">{status}</div>
      <div data-testid="total">{'Total: ' + money(total)}</div>
      <div data-testid="count">{count === 1 ? '1 item' : `${count} items`}</div>
    </div>
  );
}
