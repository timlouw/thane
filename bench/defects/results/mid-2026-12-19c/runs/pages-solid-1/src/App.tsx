import { createSignal, For, Show } from "solid-js";
import { fetchOrders, archiveOrder } from "./api.js";
import type { OrderPage } from "./api.js";

const keyOf = (page: number, search: string) => `${page}\u0000${search}`;

export default function App() {
  const [page, setPage] = createSignal(1, { ownedWrite: true });
  const [search, setSearch] = createSignal("", { ownedWrite: true });
  const [cache, setCache] = createSignal<ReadonlyMap<string, OrderPage>>(new Map(), { ownedWrite: true });
  const [errors, setErrors] = createSignal<ReadonlyMap<string, string>>(new Map(), { ownedWrite: true });
  const [inflight, setInflight] = createSignal<ReadonlySet<string>>(new Set(), { ownedWrite: true });
  const [archived, setArchived] = createSignal<ReadonlySet<number>>(new Set(), { ownedWrite: true });
  const [notice, setNotice] = createSignal("", { ownedWrite: true });

  // plain mirrors for use inside async callbacks
  const tokens = new Map<string, number>();
  let counter = 0;
  let epoch = 0;
  let curPage = 1;
  let curSearch = "";

  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

  const load = (p: number, s: string) => {
    const key = keyOf(p, s);
    const token = ++counter;
    const myEpoch = epoch;
    tokens.set(key, token);
    setInflight(prev => new Set(prev).add(key));
    setErrors(prev => {
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
    const done = () => {
      setInflight(prev => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    };
    fetchOrders(p, s).then(
      answer => {
        if (myEpoch !== epoch || tokens.get(key) !== token) return;
        setCache(prev => new Map(prev).set(key, answer));
        done();
      },
      (e: unknown) => {
        if (myEpoch !== epoch || tokens.get(key) !== token) return;
        setErrors(prev => new Map(prev).set(key, msg(e)));
        done();
      }
    );
  };

  const show = (p: number, s: string) => {
    curPage = p;
    curSearch = s;
    setPage(p);
    setSearch(s);
    load(p, s);
  };

  show(1, "");

  const key = () => keyOf(page(), search());
  const entry = () => cache().get(key());
  const error = () => errors().get(key());
  const rows = () => {
    const e = entry();
    if (!e) return [];
    const gone = archived();
    return e.rows.filter(r => !gone.has(r.id));
  };
  const pages = () => {
    const e = entry();
    return e ? Math.max(1, Math.ceil(e.total / 5)) : 1;
  };

  const archive = (id: number) => {
    setNotice("");
    setArchived(prev => new Set(prev).add(id));
    archiveOrder(id).then(
      () => {
        load(curPage, curSearch);
      },
      (e: unknown) => {
        setArchived(prev => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        setNotice(`could not archive #${id}: ${msg(e)}`);
      }
    );
  };

  const refresh = () => {
    epoch++;
    tokens.clear();
    setCache(new Map());
    setErrors(new Map());
    setInflight(new Set<string>());
    setNotice("");
    load(curPage, curSearch);
  };

  return (
    <div>
      <input
        data-testid="search"
        value=""
        onInput={e => show(1, e.currentTarget.value)}
      />
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
      <div data-testid="orders">
        <Show
          when={entry()}
          fallback={
            <Show
              when={error()}
              fallback={<p>loading orders</p>}
            >
              {m => <p>{`could not load orders: ${m()}`}</p>}
            </Show>
          }
        >
          <Show when={rows().length > 0} fallback={<p>no orders</p>}>
            <ul>
              <For each={rows()} keyed={r => r.id}>
                {r => (
                  <li>
                    <span data-testid="order">{`#${r().id} ${r().customer} R${r().amount.toFixed(2)}`}</span>
                    <button data-testid="archive" onClick={() => archive(r().id)}>
                      archive
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </div>
      <p data-testid="status">
        {entry()
          ? error()
            ? `could not refresh: ${error()}`
            : inflight().has(key())
              ? "refreshing"
              : ""
          : ""}
      </p>
      <Show when={error()}>
        <button data-testid="retry" onClick={() => load(curPage, curSearch)}>
          retry
        </button>
      </Show>
      <p data-testid="notice">{notice()}</p>
      <button data-testid="prev" disabled={page() <= 1} onClick={() => show(curPage - 1, curSearch)}>
        prev
      </button>
      <button
        data-testid="next"
        disabled={!entry() || page() >= pages()}
        onClick={() => show(curPage + 1, curSearch)}
      >
        next
      </button>
      <p data-testid="pager">{entry() ? `Page ${page()} of ${pages()}` : `Page ${page()}`}</p>
      <p data-testid="count">
        {entry() ? `${entry()!.total} ${entry()!.total === 1 ? "order" : "orders"}` : ""}
      </p>
    </div>
  );
}
