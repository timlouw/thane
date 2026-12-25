import { For, Match, Show, Switch, createMemo, createSignal, onSettled } from "solid-js";
import { archiveOrder, fetchOrders, type OrderPage } from "./api.js";

const PAGE_SIZE = 5;

/** What the app holds for one page and one search: the newest answer kept, and the latest read asked for it. */
type Entry = {
  /** sequence number of the latest read asked for this page and search */
  seq: number;
  /** that latest read is still in the air */
  busy: boolean;
  /** that latest read failed with this message */
  error?: string;
  /** the newest answer that has landed, kept */
  answer?: OrderPage;
  /** sequence number of the read the kept answer came from */
  answerSeq: number;
};

type View = { page: number; search: string };

const keyOf = (page: number, search: string): string => JSON.stringify([page, search]);
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const withoutId = (ids: ReadonlySet<number>, id: number): Set<number> => {
  const next = new Set(ids);
  next.delete(id);
  return next;
};

export default function App() {
  const [view, setView] = createSignal<View>({ page: 1, search: "" });
  const [cache, setCache] = createSignal<Map<string, Entry>>(new Map());
  const [pendingArchive, setPendingArchive] = createSignal<ReadonlySet<number>>(new Set());
  const [archived, setArchived] = createSignal<ReadonlySet<number>>(new Set());
  const [notice, setNotice] = createSignal("");

  let seqCounter = 0;
  /** reads asked up to this sequence number were dropped by a refresh and never show */
  let floor = 0;

  function updateEntry(key: string, change: (entry: Entry | undefined) => Entry | null): void {
    setCache(map => {
      const next = change(map.get(key));
      if (next === null) return map;
      return new Map(map).set(key, next);
    });
  }

  function read(page: number, search: string): void {
    const key = keyOf(page, search);
    const seq = ++seqCounter;
    updateEntry(key, entry => ({ seq, busy: true, answer: entry?.answer, answerSeq: entry?.answerSeq ?? 0 }));
    fetchOrders(page, search).then(
      answer =>
        updateEntry(key, entry => {
          if (!entry || seq <= floor) return null;
          const newer = seq >= entry.answerSeq;
          const latest = seq === entry.seq;
          return {
            ...entry,
            answer: newer ? answer : entry.answer,
            answerSeq: newer ? seq : entry.answerSeq,
            busy: latest ? false : entry.busy,
            error: latest ? undefined : entry.error,
          };
        }),
      err =>
        updateEntry(key, entry => {
          if (!entry || seq <= floor || seq !== entry.seq) return null;
          return { ...entry, busy: false, error: errorText(err) };
        }),
    );
  }

  function show(page: number, search: string): void {
    setView({ page, search });
    read(page, search);
  }

  function archive(id: number): void {
    setNotice("");
    setPendingArchive(ids => new Set(ids).add(id));
    archiveOrder(id).then(
      () => {
        setPendingArchive(ids => withoutId(ids, id));
        setArchived(ids => new Set(ids).add(id));
        const current = view();
        read(current.page, current.search);
      },
      err => {
        setPendingArchive(ids => withoutId(ids, id));
        setNotice(`could not archive #${id}: ${errorText(err)}`);
      },
    );
  }

  function refresh(): void {
    floor = seqCounter;
    setCache(new Map());
    setNotice("");
    const current = view();
    read(current.page, current.search);
  }

  const entry = createMemo(() => cache().get(keyOf(view().page, view().search)));
  const answer = createMemo(() => entry()?.answer);
  const hasAnswer = () => answer() !== undefined;
  const pages = createMemo(() => Math.max(1, Math.ceil((answer()?.total ?? 0) / PAGE_SIZE)));
  const rows = createMemo(() =>
    (answer()?.rows ?? []).filter(row => !pendingArchive().has(row.id) && !archived().has(row.id)),
  );
  const loadError = () => (hasAnswer() ? undefined : entry()?.error);
  const failed = () => {
    const current = entry();
    return current !== undefined && current.error !== undefined && !current.busy;
  };
  const status = () => {
    const current = entry();
    if (!hasAnswer() || current === undefined) return "";
    if (current.busy) return "refreshing";
    return current.error !== undefined ? `could not refresh: ${current.error}` : "";
  };
  const pagerText = () => (hasAnswer() ? `Page ${view().page} of ${pages()}` : `Page ${view().page}`);
  const countText = () => {
    const shown = answer();
    if (shown === undefined) return "";
    return `${shown.total} ${shown.total === 1 ? "order" : "orders"}`;
  };
  const canNext = () => hasAnswer() && view().page < pages();

  onSettled(() => read(1, ""));

  return (
    <main>
      <input
        data-testid="search"
        value={view().search}
        onInput={e => show(1, e.currentTarget.value)}
      />
      <p data-testid="notice">{notice()}</p>
      <p data-testid="status">{status()}</p>
      <Show when={failed()}>
        <button
          data-testid="retry"
          onClick={() => {
            const current = view();
            read(current.page, current.search);
          }}
        >
          retry
        </button>
      </Show>
      <div data-testid="orders">
        <Switch fallback={<p>loading orders</p>}>
          <Match when={loadError()}>
            <p>could not load orders: {loadError()}</p>
          </Match>
          <Match when={hasAnswer() && rows().length === 0}>
            <p>no orders</p>
          </Match>
          <Match when={hasAnswer()}>
            <ul>
              <For each={rows()}>
                {row => (
                  <li>
                    <span data-testid="order">{`#${row.id} ${row.customer} R${row.amount.toFixed(2)}`}</span>{" "}
                    <button data-testid="archive" onClick={() => archive(row.id)}>
                      archive
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Match>
        </Switch>
      </div>
      <p data-testid="pager">{pagerText()}</p>
      <p data-testid="count">{countText()}</p>
      <button
        data-testid="prev"
        disabled={view().page === 1}
        onClick={() => {
          const current = view();
          if (current.page > 1) show(current.page - 1, current.search);
        }}
      >
        prev
      </button>
      <button
        data-testid="next"
        disabled={!canNext()}
        onClick={() => {
          const current = view();
          if (canNext()) show(current.page + 1, current.search);
        }}
      >
        next
      </button>
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
    </main>
  );
}
