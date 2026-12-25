import { createEffect, createSignal, For } from "solid-js";
import { archiveOrder, fetchOrders, type OrderPage } from "./api.js";

type Entry = { answer?: OrderPage; error?: string; pending: boolean };

const PAGE_SIZE = 5;

const keyOf = (page: number, search: string) => JSON.stringify([page, search]);
const pagesOf = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));
const amount = (n: number) => `R${n.toFixed(2)}`;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export default function App() {
  const [page, setPage] = createSignal(1);
  const [search, setSearch] = createSignal("");
  // Bumped to read the page shown again (retry, archive accepted).
  const [again, setAgain] = createSignal(0);
  // The latest kept answer and read state for every page and search.
  const [kept, setKept] = createSignal<Record<string, Entry>>({});
  // Orders in flight or accepted for archive: never shown again.
  const [hidden, setHidden] = createSignal<Record<number, true>>({});
  const [notice, setNotice] = createSignal("");

  // Plain bookkeeping: which read is the latest for a key, and which refresh generation is current.
  // Answers from older reads or older generations are ignored.
  let generation = 0;
  let requests = 0;
  const latest = new Map<string, number>();

  const read = (p: number, s: string) => {
    const key = keyOf(p, s);
    const id = ++requests;
    const gen = generation;
    latest.set(key, id);
    const stillLatest = () => gen === generation && latest.get(key) === id;
    setKept(k => ({ ...k, [key]: { answer: k[key]?.answer, pending: true } }));
    fetchOrders(p, s).then(
      answer => {
        if (stillLatest()) setKept(k => ({ ...k, [key]: { answer, pending: false } }));
      },
      err => {
        if (stillLatest()) {
          setKept(k => ({ ...k, [key]: { answer: k[key]?.answer, error: messageOf(err), pending: false } }));
        }
      },
    );
  };

  // Every time a page is shown, or read again, ask for it.
  createEffect(
    () => ({ page: page(), search: search(), again: again() }),
    shown => read(shown.page, shown.search),
  );

  const entry = () => kept()[keyOf(page(), search())];
  const answer = () => entry()?.answer;
  const rows = () => (answer()?.rows ?? []).filter(o => !hidden()[o.id]);
  const pages = () => {
    const a = answer();
    return a ? pagesOf(a.total) : 0;
  };

  const status = () => {
    if (!answer()) return "";
    if (entry()?.pending) return "refreshing";
    const error = entry()?.error;
    return error ? `could not refresh: ${error}` : "";
  };

  const pagerText = () => (answer() ? `Page ${page()} of ${pages()}` : `Page ${page()}`);
  const countText = () => {
    const a = answer();
    if (!a) return "";
    return `${a.total} ${a.total === 1 ? "order" : "orders"}`;
  };

  const archive = (id: number) => {
    setNotice("");
    setHidden(h => ({ ...h, [id]: true }));
    archiveOrder(id).then(
      () => setAgain(n => n + 1),
      err => {
        setHidden(h => {
          const next = { ...h };
          delete next[id];
          return next;
        });
        setNotice(`could not archive #${id}: ${messageOf(err)}`);
      },
    );
  };

  const refresh = () => {
    generation++;
    setKept({});
    setNotice("");
    setAgain(n => n + 1);
  };

  const listBody = () => {
    if (answer()) {
      if (rows().length === 0) return "no orders";
      return (
        <ul>
          <For each={rows()}>
            {order => (
              <li>
                <span data-testid="order">{`#${order.id} ${order.customer} ${amount(order.amount)}`}</span>
                <button data-testid="archive" onClick={() => archive(order.id)}>
                  archive
                </button>
              </li>
            )}
          </For>
        </ul>
      );
    }
    const error = entry()?.error;
    return error ? `could not load orders: ${error}` : "loading orders";
  };

  return (
    <main>
      <input
        data-testid="search"
        value={search()}
        onInput={e => {
          setSearch(e.currentTarget.value);
          setPage(1);
        }}
      />
      <div data-testid="status">{status()}</div>
      <div data-testid="notice">{notice()}</div>
      <div data-testid="orders">{listBody()}</div>
      {entry()?.error ? (
        <button data-testid="retry" onClick={() => setAgain(n => n + 1)}>
          retry
        </button>
      ) : null}
      <div>
        <button data-testid="prev" disabled={page() === 1} onClick={() => setPage(p => p - 1)}>
          prev
        </button>
        <span data-testid="pager">{pagerText()}</span>
        <button data-testid="next" disabled={!answer() || page() >= pages()} onClick={() => setPage(p => p + 1)}>
          next
        </button>
      </div>
      <div data-testid="count">{countText()}</div>
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
    </main>
  );
}
