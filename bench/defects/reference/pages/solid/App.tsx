// The reference orders in Solid 2.0. Every answer is kept in a store under its page and search, with the read of
// that key in the air and the failure of its latest read; the reads are asked by the handlers and written when they
// answer. What shows is the entry of the page and search shown, so an answer for another key is kept and never
// shown. The archives in the air or accepted are a store of their own, left out of every answer.
import { createMemo, createSignal, createStore, For, onSettled, Show } from 'solid-js';
import { type OrderPage, archiveOrder, fetchOrders } from './api.js';

type Entry = {
  /** the latest answer that arrived for the key */
  answer?: OrderPage;
  /** the latest read of the key, while it is in the air */
  reading?: number;
  /** the message of the latest read, when it failed */
  failure?: string;
};

const PER_PAGE = 5;
const keyOf = (page: number, search: string): string => `${page}\n${search}`;
const amount = (value: number): string => `R${value.toFixed(2)}`;
const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

export default function App() {
  const [page, setPage] = createSignal(1);
  const [search, setSearch] = createSignal('');
  const [kept, setKept] = createStore<Record<string, Entry>>({});
  const [archived, setArchived] = createStore<Record<number, boolean>>({});
  const [notice, setNotice] = createSignal('');
  let reads = 0;
  // The page and search shown, for the read an accepted archive asks: a read of the signals lags their writes
  let shown = { page: 1, search: '' };

  const read = (at: number, text: string): void => {
    const key = keyOf(at, text);
    const mine = ++reads;
    setKept((all) => {
      all[key] = { answer: all[key]?.answer, reading: mine };
    });
    fetchOrders(at, text).then(
      (answer) =>
        setKept((all) => {
          const latest = all[key]?.reading === mine;
          all[key] = latest ? { answer } : { ...all[key], answer };
        }),
      (thrown: unknown) =>
        setKept((all) => {
          if (all[key]?.reading === mine) all[key] = { answer: all[key]?.answer, failure: message(thrown) };
        }),
    );
  };

  const show = (at: number, text: string): void => {
    shown = { page: at, search: text };
    setPage(at);
    setSearch(text);
    read(at, text);
  };

  onSettled(() => read(1, ''));

  const refresh = (): void => {
    setKept((all) => {
      for (const key of Object.keys(all)) delete all[key];
    });
    setNotice('');
    read(shown.page, shown.search);
  };

  const archive = (id: number): void => {
    setNotice('');
    setArchived((all) => {
      all[id] = true;
    });
    archiveOrder(id).then(
      () => read(shown.page, shown.search),
      (thrown: unknown) => {
        setArchived((all) => {
          delete all[id];
        });
        setNotice(`could not archive #${id}: ${message(thrown)}`);
      },
    );
  };

  const entry = createMemo((): Entry => kept[keyOf(page(), search())] ?? {});
  const answer = createMemo(() => entry().answer);
  const failed = createMemo(() => entry().failure !== undefined && entry().reading === undefined);
  const rows = createMemo(() => (answer()?.rows ?? []).filter((order) => !archived[order.id]));
  const pages = createMemo(() => Math.max(1, Math.ceil((answer()?.total ?? 0) / PER_PAGE)));
  const status = createMemo(() => {
    if (answer() === undefined) return '';
    if (entry().reading !== undefined) return 'refreshing';
    return failed() ? `could not refresh: ${entry().failure}` : '';
  });
  const count = createMemo(() => {
    const total = answer()?.total;
    return total === undefined ? '' : total === 1 ? '1 order' : `${total} orders`;
  });

  return (
    <main>
      <input data-testid="search" value={search()} onInput={(event) => show(1, event.currentTarget.value)} />
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
      <p data-testid="status">{status()}</p>
      <p data-testid="notice">{notice()}</p>
      <section data-testid="orders">
        <Show
          when={answer() !== undefined}
          fallback={
            <Show when={failed()} fallback={<p>loading orders</p>}>
              <p>could not load orders: {entry().failure}</p>
            </Show>
          }
        >
          <ul>
            <For each={rows()} fallback={<p>no orders</p>}>
              {(order) => (
                <li>
                  <span data-testid="order">
                    #{order.id} {order.customer} {amount(order.amount)}
                  </span>{' '}
                  <button data-testid="archive" onClick={() => archive(order.id)}>
                    archive
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>
      <Show when={failed()}>
        <button data-testid="retry" onClick={() => read(shown.page, shown.search)}>
          retry
        </button>
      </Show>
      <nav>
        <button data-testid="prev" disabled={page() <= 1} onClick={() => show(shown.page - 1, shown.search)}>
          prev
        </button>
        <span data-testid="pager">{answer() === undefined ? `Page ${page()}` : `Page ${page()} of ${pages()}`}</span>
        <button
          data-testid="next"
          disabled={answer() === undefined || page() >= pages()}
          onClick={() => show(shown.page + 1, shown.search)}
        >
          next
        </button>
      </nav>
      <p data-testid="count">{count()}</p>
    </main>
  );
}
