import { createSignal, createMemo, For, Show, onSettled } from 'solid-js';
import { fetchOrders, archiveOrder } from './api.js';
import type { OrderPage } from './api.d.ts';

type Req = { seq: number; state: 'pending' | 'ok' | 'failed'; msg: string };

const keyOf = (page: number, search: string) => page + '\u0000' + search;
const msgOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [search, setSearch] = createSignal('');
  const [page, setPage] = createSignal(1);
  const [cache, setCache] = createSignal<Record<string, OrderPage>>({});
  const [reqs, setReqs] = createSignal<Record<string, Req>>({});
  const [archived, setArchived] = createSignal<ReadonlySet<number>>(new Set());
  const [notice, setNotice] = createSignal('');

  let seqCounter = 0;
  let epoch = 0;
  const applied: Record<string, number> = {};

  const read = (p: number, s: string) => {
    const key = keyOf(p, s);
    const seq = ++seqCounter;
    const myEpoch = epoch;
    setReqs((m) => ({ ...m, [key]: { seq, state: 'pending', msg: '' } }));
    fetchOrders(p, s).then(
      (ans) => {
        if (myEpoch !== epoch) return;
        if (seq < (applied[key] ?? 0)) return;
        applied[key] = seq;
        setCache((c) => ({ ...c, [key]: ans }));
        setReqs((m) => (m[key]?.seq === seq ? { ...m, [key]: { seq, state: 'ok', msg: '' } } : m));
      },
      (e: unknown) => {
        if (myEpoch !== epoch) return;
        setReqs((m) =>
          m[key]?.seq === seq ? { ...m, [key]: { seq, state: 'failed', msg: msgOf(e) } } : m,
        );
      },
    );
  };

  onSettled(() => {
    read(page(), search());
  });

  const key = createMemo(() => keyOf(page(), search()));
  const entry = createMemo(() => cache()[key()]);
  const req = createMemo(() => reqs()[key()]);
  const rows = createMemo(() => (entry()?.rows ?? []).filter((o) => !archived().has(o.id)));
  const pages = createMemo(() => Math.max(1, Math.ceil((entry()?.total ?? 0) / 5)));

  const status = () => {
    const r = req();
    if (!entry() || !r) return '';
    if (r.state === 'pending') return 'refreshing';
    if (r.state === 'failed') return 'could not refresh: ' + r.msg;
    return '';
  };

  const go = (p: number, s: string) => {
    setPage(p);
    setSearch(s);
    read(p, s);
  };

  const archive = (id: number) => {
    setNotice('');
    setArchived((a) => new Set(a).add(id));
    archiveOrder(id).then(
      () => {
        read(page(), search());
      },
      (e: unknown) => {
        setArchived((a) => {
          const n = new Set(a);
          n.delete(id);
          return n;
        });
        setNotice('could not archive #' + id + ': ' + msgOf(e));
      },
    );
  };

  const refresh = () => {
    epoch++;
    for (const k of Object.keys(applied)) delete applied[k];
    setCache({});
    setReqs({});
    setNotice('');
    read(page(), search());
  };

  return (
    <div>
      <input
        data-testid="search"
        value={search()}
        onInput={(e) => go(1, e.currentTarget.value)}
      />
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
      <div data-testid="status">{status()}</div>
      <div data-testid="notice">{notice()}</div>
      <div data-testid="orders">
        <Show
          when={entry()}
          fallback={
            <Show
              when={req()?.state === 'failed'}
              fallback={<span>loading orders</span>}
            >
              <span>could not load orders: {req()?.msg}</span>
            </Show>
          }
        >
          <Show when={rows().length > 0} fallback={<span>no orders</span>}>
            <ul>
              <For each={rows()} keyed={(o) => o.id}>
                {(o) => (
                  <li>
                    <span data-testid="order">
                      {'#' + o().id + ' ' + o().customer + ' R' + o().amount.toFixed(2)}
                    </span>
                    <button data-testid="archive" onClick={() => archive(o().id)}>
                      archive
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </div>
      <Show when={req()?.state === 'failed'}>
        <button data-testid="retry" onClick={() => read(page(), search())}>
          retry
        </button>
      </Show>
      <button data-testid="prev" disabled={page() <= 1} onClick={() => go(page() - 1, search())}>
        prev
      </button>
      <button
        data-testid="next"
        disabled={!entry() || page() >= pages()}
        onClick={() => go(page() + 1, search())}
      >
        next
      </button>
      <div data-testid="pager">
        {entry() ? 'Page ' + page() + ' of ' + pages() : 'Page ' + page()}
      </div>
      <div data-testid="count">
        {entry() ? entry()!.total + (entry()!.total === 1 ? ' order' : ' orders') : ''}
      </div>
    </div>
  );
}
