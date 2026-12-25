import { createSignal, For, onSettled } from "solid-js";
import { archiveOrder, fetchOrders } from "./api.js";

type Order = { id: number; customer: string; amount: number };
type Answer = { rows: Order[]; total: number };

type State = {
  /** the latest answer kept for each page and search, by key */
  cache: Record<string, Answer>;
  /** the sequence number of the read in the air for each key */
  inflight: Record<string, number>;
  /** the message of the latest read of each key, when that read failed */
  failed: Record<string, string>;
  /** ids of orders whose archive is in the air or was accepted */
  off: number[];
  notice: string;
};

const PAGE_SIZE = 5;

const keyOf = (page: number, search: string): string => JSON.stringify([page, search]);

const without = <T,>(record: Record<string, T>, key: string): Record<string, T> => {
  const copy = { ...record };
  delete copy[key];
  return copy;
};

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export default function App() {
  const [state, setState] = createSignal<State>({
    cache: {},
    inflight: {},
    failed: {},
    off: [],
    notice: "",
  });
  const [view, setView] = createSignal({ page: 1, search: "" });
  let sequence = 0;

  const shownKey = () => keyOf(view().page, view().search);
  const shown = (): Answer | undefined => state().cache[shownKey()];
  const pageCount = () => {
    const answer = shown();
    return answer ? Math.max(1, Math.ceil(answer.total / PAGE_SIZE)) : 1;
  };
  const rows = () => (shown()?.rows ?? []).filter((order) => !state().off.includes(order.id));
  const hasFailure = () => shownKey() in state().failed;

  const load = (page: number, search: string) => {
    const key = keyOf(page, search);
    const seq = ++sequence;
    setState((s) => ({ ...s, inflight: { ...s.inflight, [key]: seq }, failed: without(s.failed, key) }));
    fetchOrders(page, search).then(
      (answer) =>
        setState((s) => {
          if (s.inflight[key] !== seq) return s;
          return { ...s, inflight: without(s.inflight, key), cache: { ...s.cache, [key]: answer } };
        }),
      (error: unknown) =>
        setState((s) => {
          if (s.inflight[key] !== seq) return s;
          return { ...s, inflight: without(s.inflight, key), failed: { ...s.failed, [key]: messageOf(error) } };
        }),
    );
  };

  const show = (page: number, search: string) => {
    setView({ page, search });
    load(page, search);
  };

  const reloadShown = () => {
    const current = view();
    load(current.page, current.search);
  };

  const archive = (id: number) => {
    setState((s) => ({ ...s, notice: "", off: [...s.off, id] }));
    archiveOrder(id).then(
      () => reloadShown(),
      (error: unknown) =>
        setState((s) => ({
          ...s,
          off: s.off.filter((other) => other !== id),
          notice: `could not archive #${id}: ${messageOf(error)}`,
        })),
    );
  };

  const refresh = () => {
    setState((s) => ({ ...s, cache: {}, inflight: {}, failed: {}, notice: "" }));
    reloadShown();
  };

  const status = () => {
    const key = shownKey();
    if (shown() && key in state().inflight) return "refreshing";
    if (shown() && key in state().failed) return `could not refresh: ${state().failed[key]}`;
    return "";
  };

  const emptyMessage = () =>
    hasFailure() ? `could not load orders: ${state().failed[shownKey()]}` : "loading orders";

  onSettled(() => show(1, ""));

  return (
    <main>
      <input data-testid="search" onInput={(e) => show(1, e.currentTarget.value)} />

      <div data-testid="orders">
        {shown() ? (
          rows().length === 0 ? (
            <p>no orders</p>
          ) : (
            <ul>
              <For each={rows()}>
                {(order) => (
                  <li>
                    <span data-testid="order">
                      {`#${order.id} ${order.customer} R${order.amount.toFixed(2)}`}
                    </span>
                    <button data-testid="archive" onClick={() => archive(order.id)}>
                      archive
                    </button>
                  </li>
                )}
              </For>
            </ul>
          )
        ) : (
          <p>{emptyMessage()}</p>
        )}
      </div>

      <p data-testid="status">{status()}</p>

      {hasFailure() ? (
        <button data-testid="retry" onClick={reloadShown}>
          retry
        </button>
      ) : null}

      <div>
        <button
          data-testid="prev"
          disabled={view().page === 1}
          onClick={() => show(view().page - 1, view().search)}
        >
          prev
        </button>
        <span data-testid="pager">
          {shown() ? `Page ${view().page} of ${pageCount()}` : `Page ${view().page}`}
        </span>
        <button
          data-testid="next"
          disabled={!(shown() && view().page < pageCount())}
          onClick={() => show(view().page + 1, view().search)}
        >
          next
        </button>
      </div>

      <p data-testid="count">
        {shown() ? `${shown()!.total} ${shown()!.total === 1 ? "order" : "orders"}` : ""}
      </p>

      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>

      <p data-testid="notice">{state().notice}</p>
    </main>
  );
}
