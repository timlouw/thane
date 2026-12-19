import { fetchCart, setQuantity } from './api.js';
import type { CartLine } from './api.js';

export type Snapshot = {
  phase: 'loading' | 'error' | 'ready';
  error: string;
  lines: CartLine[];
  status: string;
};

type Hold = { quantity: number; inflight: number; waiting: Set<number> };

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function createStore() {
  let phase: Snapshot['phase'] = 'loading';
  let error = '';
  let server: CartLine[] = [];
  let failure = '';
  let saving = 0;
  let seq = 0;
  let applied = 0;
  let started = false;
  const holds = new Map<number, Hold>();
  const listeners = new Set<() => void>();
  let snap: Snapshot = { phase, error, lines: [], status: '' };

  const publish = () => {
    const lines: CartLine[] = [];
    for (const l of server) {
      const h = holds.get(l.id);
      const quantity = h ? h.quantity : l.quantity;
      if (quantity > 0) lines.push({ ...l, quantity });
    }
    snap = { phase, error, lines, status: saving > 0 ? 'saving' : failure };
    listeners.forEach((f) => f());
  };

  const settle = (id: number) => {
    const h = holds.get(id);
    if (h && h.inflight === 0 && h.waiting.size === 0) holds.delete(id);
  };

  const load = (isRefresh: boolean, owner?: number) => {
    const n = ++seq;
    if (owner !== undefined) holds.get(owner)?.waiting.add(n);
    if (isRefresh) failure = '';
    fetchCart().then(
      (data) => {
        if (n > applied) {
          applied = n;
          server = data;
          phase = 'ready';
          for (const [id, h] of holds) {
            for (const w of [...h.waiting]) if (w <= n) h.waiting.delete(w);
            settle(id);
          }
        } else {
          for (const [id, h] of holds) {
            h.waiting.delete(n);
            settle(id);
          }
        }
        publish();
      },
      (e: unknown) => {
        for (const [id, h] of holds) {
          h.waiting.delete(n);
          settle(id);
        }
        if (phase === 'ready' || server.length > 0) failure = `could not refresh: ${message(e)}`;
        else {
          phase = 'error';
          error = message(e);
        }
        publish();
      },
    );
  };

  return {
    subscribe(f: () => void) {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
    getSnapshot: () => snap,
    init() {
      if (started) return;
      started = true;
      load(false);
    },
    retry() {
      phase = 'loading';
      error = '';
      publish();
      load(false);
    },
    refresh() {
      load(true);
      publish();
    },
    change(id: number, delta: number) {
      const line = server.find((l) => l.id === id);
      if (!line) return;
      let h = holds.get(id);
      if (!h) {
        h = { quantity: line.quantity, inflight: 0, waiting: new Set() };
        holds.set(id, h);
      }
      const q = Math.max(0, h.quantity + delta);
      h.quantity = q;
      h.inflight++;
      saving++;
      failure = '';
      publish();
      setQuantity(id, q).then(
        () => {
          saving--;
          h.inflight--;
          load(false, id);
          publish();
        },
        (e: unknown) => {
          saving--;
          h.inflight--;
          failure = `could not save: ${message(e)}`;
          settle(id);
          publish();
        },
      );
    },
  };
}
