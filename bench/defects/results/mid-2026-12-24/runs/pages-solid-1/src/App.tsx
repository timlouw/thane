import { createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import { archiveOrder, fetchOrders, type OrderPage } from './api.js';

const PAGE_SIZE = 5;

/** What is known about one page of one search. */
type Entry = {
  /** the latest answer, and the number of the read that got it */
  kept?: OrderPage;
  keptRead: number;
  /** the number of the latest read, and how it went */
  latestRead: number;
  reading: boolean;
  error?: string;
};

const keyOf = (page: number, search: string) => JSON.stringify([page, search]);
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const money = (amount: number) => `R${amount.toFixed(2)}`;

function createOrders() {
  // Plain state, so that handlers and answers always see the current values; `changed` tells the view.
  const entries = new Map<string, Entry>();
  /** ids whose archive is in the air or was accepted */
  const archived = new Set<number>();
  let page = 1;
  let search = '';
  let notice = '';
  let reads = 0;
  const [version, setVersion] = createSignal(0);
  const changed = () => setVersion((v) => v + 1);

  function read() {
    const key = keyOf(page, search);
    const number = ++reads;
    const entry = entries.get(key) ?? { keptRead: 0, latestRead: 0, reading: false };
    entries.set(key, entry);
    entry.latestRead = number;
    entry.reading = true;
    entry.error = undefined;
    changed();
    // `refresh` drops entries, so an answer to a read from before it lands on an entry nothing looks at.
    fetchOrders(page, search).then(
      (answer) => {
        if (number < entry.keptRead) return;
        entry.kept = answer;
        entry.keptRead = number;
        if (number === entry.latestRead) entry.reading = false;
        changed();
      },
      (error: unknown) => {
        if (number !== entry.latestRead) return;
        entry.reading = false;
        entry.error = messageOf(error);
        changed();
      },
    );
  }

  const view = createMemo(() => {
    version();
    const entry = entries.get(keyOf(page, search));
    const kept = entry?.kept;
    const pages = kept && Math.max(1, Math.ceil(kept.total / PAGE_SIZE));
    const error = entry?.error;
    let message = '';
    if (!kept) message = error === undefined ? 'loading orders' : `could not load orders: ${error}`;
    let status = '';
    if (kept && error !== undefined) status = `could not refresh: ${error}`;
    else if (kept && entry?.reading) status = 'refreshing';
    const rows = kept ? kept.rows.filter((order) => !archived.has(order.id)) : [];
    if (kept && rows.length === 0) message = 'no orders';
    return {
      rows,
      message,
      status,
      notice,
      failed: error !== undefined,
      pager: pages ? `Page ${page} of ${pages}` : `Page ${page}`,
      count: kept ? `${kept.total} ${kept.total === 1 ? 'order' : 'orders'}` : '',
      first: page === 1,
      last: !pages || page >= pages,
    };
  });

  return {
    view,
    read,
    search(text: string) {
      search = text;
      page = 1;
      read();
    },
    turn(by: number) {
      page = Math.max(1, page + by);
      read();
    },
    refresh() {
      entries.clear();
      notice = '';
      read();
    },
    archive(id: number) {
      if (archived.has(id)) return;
      archived.add(id);
      notice = '';
      changed();
      archiveOrder(id).then(
        () => read(),
        (error: unknown) => {
          archived.delete(id);
          notice = `could not archive #${id}: ${messageOf(error)}`;
          changed();
        },
      );
    },
  };
}

export default function App() {
  const orders = createOrders();
  const view = orders.view;
  onSettled(() => orders.read());

  return (
    <main>
      <h1>Orders</h1>
      <input
        data-testid="search"
        type="search"
        aria-label="Search orders"
        onInput={(event) => orders.search(event.currentTarget.value)}
      />
      <button data-testid="refresh" onClick={() => orders.refresh()}>
        refresh
      </button>
      <p data-testid="status">{view().status}</p>
      <p data-testid="notice">{view().notice}</p>
      <Show when={view().failed}>
        <button data-testid="retry" onClick={() => orders.read()}>
          retry
        </button>
      </Show>
      <div data-testid="orders">
        <p>{view().message}</p>
        <ul>
          <For each={view().rows} keyed={(order) => order.id}>
            {(order) => (
              <li>
                <span data-testid="order">
                  {`#${order().id} ${order().customer} ${money(order().amount)}`}
                </span>{' '}
                <button data-testid="archive" onClick={() => orders.archive(order().id)}>
                  archive
                </button>
              </li>
            )}
          </For>
        </ul>
      </div>
      <button data-testid="prev" disabled={view().first} onClick={() => orders.turn(-1)}>
        prev
      </button>
      <span data-testid="pager">{view().pager}</span>
      <button data-testid="next" disabled={view().last} onClick={() => orders.turn(1)}>
        next
      </button>
      <p data-testid="count">{view().count}</p>
    </main>
  );
}
