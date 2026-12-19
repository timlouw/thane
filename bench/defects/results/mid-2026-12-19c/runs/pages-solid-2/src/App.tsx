import { createSignal, createMemo, For, Show, onSettled } from "solid-js";
import { fetchOrders, archiveOrder } from "./api.js";
import type { OrderPage } from "./api.js";

type Entry = { data?: OrderPage; error?: string; loading: boolean };

const keyOf = (page: number, search: string) => `${page}\u0000${search}`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [page, setPage] = createSignal(1);
  const [search, setSearch] = createSignal("");
  const [entries, setEntries] = createSignal<Record<string, Entry>>({});
  const [hidden, setHidden] = createSignal<ReadonlySet<number>>(new Set());
  const [notice, setNotice] = createSignal("");
  const tokens = new Map<string, number>();
  let counter = 0;

  const setEntry = (key: string, entry: Entry) =>
    setEntries(prev => ({ ...prev, [key]: entry }));

  const load = (p: number, s: string) => {
    const key = keyOf(p, s);
    const token = ++counter;
    tokens.set(key, token);
    setEntries(prev => ({ ...prev, [key]: { data: prev[key]?.data, loading: true } }));
    fetchOrders(p, s).then(
      res => {
        if (tokens.get(key) !== token) return;
        setEntry(key, { data: res, loading: false });
      },
      (e: unknown) => {
        if (tokens.get(key) !== token) return;
        setEntries(prev => ({
          ...prev,
          [key]: { data: prev[key]?.data, loading: false, error: messageOf(e) }
        }));
      }
    );
  };

  const entry = createMemo<Entry | undefined>(() => entries()[keyOf(page(), search())]);
  const data = () => entry()?.data;
  const rows = createMemo(() => (data()?.rows ?? []).filter(o => !hidden().has(o.id)));
  const pages = () => Math.max(1, Math.ceil((data()?.total ?? 0) / 5));

  const goto = (p: number) => {
    setPage(p);
    load(p, search());
  };

  const onSearch = (text: string) => {
    setSearch(text);
    setPage(1);
    load(1, text);
  };

  const refresh = () => {
    tokens.clear();
    setEntries({});
    setNotice("");
    load(page(), search());
  };

  const archive = (id: number) => {
    setNotice("");
    setHidden(prev => new Set(prev).add(id));
    archiveOrder(id).then(
      () => load(page(), search()),
      (e: unknown) => {
        setHidden(prev => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        setNotice(`could not archive #${id}: ${messageOf(e)}`);
      }
    );
  };

  onSettled(() => load(1, ""));

  const status = () => {
    const e = entry();
    if (!e?.data) return "";
    if (e.loading) return "refreshing";
    if (e.error !== undefined) return `could not refresh: ${e.error}`;
    return "";
  };

  return (
    <div>
      <input
        data-testid="search"
        value={search()}
        onInput={e => onSearch(e.currentTarget.value)}
      />
      <button data-testid="refresh" onClick={refresh}>refresh</button>
      <div data-testid="orders">
        <Show
          when={data()}
          fallback={
            <Show
              when={entry()?.error !== undefined && !entry()?.loading}
              fallback={<span>loading orders</span>}
            >
              <span>could not load orders: {entry()?.error}</span>
            </Show>
          }
        >
          <Show when={rows().length > 0} fallback={<span>no orders</span>}>
            <ul>
              <For each={rows()}>
                {o => (
                  <li>
                    <span data-testid="order">
                      {`#${o.id} ${o.customer} R${o.amount.toFixed(2)}`}
                    </span>
                    <button data-testid="archive" onClick={() => archive(o.id)}>archive</button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </div>
      <div data-testid="status">{status()}</div>
      <Show when={entry()?.error !== undefined && !entry()?.loading}>
        <button data-testid="retry" onClick={() => load(page(), search())}>retry</button>
      </Show>
      <button data-testid="prev" disabled={page() <= 1} onClick={() => goto(page() - 1)}>prev</button>
      <button
        data-testid="next"
        disabled={!data() || page() >= pages()}
        onClick={() => goto(page() + 1)}
      >
        next
      </button>
      <div data-testid="pager">
        {data() ? `Page ${page()} of ${pages()}` : `Page ${page()}`}
      </div>
      <div data-testid="count">
        {data() ? `${data()!.total} ${data()!.total === 1 ? "order" : "orders"}` : ""}
      </div>
      <div data-testid="notice">{notice()}</div>
    </div>
  );
}
