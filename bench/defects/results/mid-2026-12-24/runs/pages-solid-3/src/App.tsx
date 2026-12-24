import { For, Show, createSignal, onSettled } from 'solid-js';
import { archiveOrder, fetchOrders } from './api.js';
import type { Order, OrderPage } from './api.js';

/** what is known of one page of one search */
type Entry = { answer?: OrderPage; pending: boolean; error?: string };

const keyOf = (page: number, search: string) => `${page}:${search}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export default function App() {
  const [search, setSearch] = createSignal('');
  const [page, setPage] = createSignal(1);
  const [entries, setEntries] = createSignal<ReadonlyMap<string, Entry>>(new Map());
  /** orders whose archive is in the air or was accepted */
  const [hidden, setHidden] = createSignal<ReadonlySet<number>>(new Set<number>());
  const [notice, setNotice] = createSignal('');

  // Bookkeeping of the reads, by their number: nothing on the page reads it.
  let lastRead = 0;
  let droppedUpTo = 0;
  const latest = new Map<string, number>();
  const answered = new Map<string, number>();

  const update = (key: string, change: (entry: Entry) => Entry) => {
    setEntries((old) => new Map(old).set(key, change(old.get(key) ?? { pending: false })));
  };

  const read = (p: number, s: string) => {
    const key = keyOf(p, s);
    const id = ++lastRead;
    latest.set(key, id);
    update(key, (entry) => ({ answer: entry.answer, pending: true }));
    fetchOrders(p, s).then(
      (answer) => {
        // An answer asked for before a refresh, or older than the one kept, is out of date.
        if (id <= droppedUpTo || id < (answered.get(key) ?? 0)) return;
        answered.set(key, id);
        const isLatest = latest.get(key) === id;
        update(key, (entry) => (isLatest ? { answer, pending: false } : { ...entry, answer }));
      },
      (error: unknown) => {
        if (id <= droppedUpTo || latest.get(key) !== id) return;
        update(key, (entry) => ({ answer: entry.answer, pending: false, error: messageOf(error) }));
      },
    );
  };

  const show = (p: number, s: string) => {
    setPage(p);
    setSearch(s);
    read(p, s);
  };

  const refresh = () => {
    droppedUpTo = lastRead;
    setEntries(new Map<string, Entry>());
    setNotice('');
    read(page(), search());
  };

  const setHiddenId = (id: number, hide: boolean) => {
    setHidden((old) => {
      const next = new Set(old);
      if (hide) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const archive = (id: number) => {
    setNotice('');
    setHiddenId(id, true);
    archiveOrder(id).then(
      () => read(page(), search()),
      (error: unknown) => {
        setHiddenId(id, false);
        setNotice(`could not archive #${id}: ${messageOf(error)}`);
      },
    );
  };

  onSettled(() => {
    read(1, '');
  });

  const entry = () => entries().get(keyOf(page(), search()));
  const answer = () => entry()?.answer;
  const error = () => entry()?.error;
  const rows = (): Order[] => (answer()?.rows ?? []).filter((order) => !hidden().has(order.id));
  const pages = () => {
    const shown = answer();
    return shown ? Math.max(1, Math.ceil(shown.total / 5)) : undefined;
  };
  const status = () => {
    if (!answer()) return '';
    if (entry()?.pending) return 'refreshing';
    const message = error();
    return message === undefined ? '' : `could not refresh: ${message}`;
  };
  const count = () => {
    const total = answer()?.total;
    if (total === undefined) return '';
    return total === 1 ? '1 order' : `${total} orders`;
  };

  return (
    <main>
      <input data-testid="search" type="search" onInput={(e) => show(1, e.currentTarget.value)} />
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
      <p data-testid="status">{status()}</p>
      <p data-testid="notice">{notice()}</p>
      <Show when={error() !== undefined}>
        <button data-testid="retry" onClick={() => read(page(), search())}>
          retry
        </button>
      </Show>
      <div data-testid="orders">
        <Show
          when={answer()}
          fallback={<p>{error() === undefined ? 'loading orders' : `could not load orders: ${error()}`}</p>}
        >
          <ul>
            <For each={rows()} keyed={(order) => order.id} fallback={<li>no orders</li>}>
              {(order) => (
                <li>
                  <span data-testid="order">{`#${order().id} ${order().customer} R${order().amount.toFixed(2)}`}</span>
                  <button data-testid="archive" onClick={() => archive(order().id)}>
                    archive
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>
      <button data-testid="prev" disabled={page() === 1} onClick={() => show(page() - 1, search())}>
        prev
      </button>
      <span data-testid="pager">{pages() === undefined ? `Page ${page()}` : `Page ${page()} of ${pages()}`}</span>
      <button data-testid="next" disabled={page() >= (pages() ?? 0)} onClick={() => show(page() + 1, search())}>
        next
      </button>
      <p data-testid="count">{count()}</p>
    </main>
  );
}
