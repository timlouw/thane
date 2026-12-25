import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { archiveOrder, fetchOrders, type OrderPage } from './api.js';

const PAGE_SIZE = 5;

type View = { page: number; search: string };
/** what is kept for one page and search: the answer of the latest read asked for it, and that read's state */
type Entry = { seq: number; pending: boolean; answer?: OrderPage; error?: string };
type Cache = Record<string, Entry>;

const keyOf = (page: number, search: string): string => JSON.stringify([page, search]);
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const pagesOf = (total: number): number => Math.max(1, Math.ceil(total / PAGE_SIZE));
const amount = (value: number): string => `R${value.toFixed(2)}`;
const countOf = (total: number): string => `${total} ${total === 1 ? 'order' : 'orders'}`;

export default function App() {
  const [view, setView] = useState<View>({ page: 1, search: '' });
  const [cache, setCache] = useState<Cache>({});
  /** orders whose archive is in the air or was accepted: they never show again */
  const [archived, setArchived] = useState<ReadonlySet<number>>(() => new Set());
  const [notice, setNotice] = useState('');
  const viewRef = useRef<View>(view);
  const seqRef = useRef(0);
  const startedRef = useRef(false);

  // Reads a page. Only the latest read asked for a key may settle that key's entry, so an older answer that
  // arrives late changes nothing.
  function load(target: View) {
    const key = keyOf(target.page, target.search);
    const seq = ++seqRef.current;
    setCache((prev) => ({ ...prev, [key]: { ...prev[key], seq, pending: true, error: undefined } }));
    fetchOrders(target.page, target.search).then(
      (answer) =>
        setCache((prev) => (prev[key]?.seq === seq ? { ...prev, [key]: { seq, pending: false, answer } } : prev)),
      (err: unknown) =>
        setCache((prev) =>
          prev[key]?.seq === seq ? { ...prev, [key]: { ...prev[key], pending: false, error: messageOf(err) } } : prev,
        ),
    );
  }

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    load(viewRef.current);
  }, []);

  function show(next: View) {
    viewRef.current = next;
    setView(next);
    load(next);
  }

  function onSearch(event: ChangeEvent<HTMLInputElement>) {
    show({ page: 1, search: event.target.value });
  }

  function refresh() {
    setNotice('');
    setCache({});
    load(viewRef.current);
  }

  function archive(id: number) {
    setNotice('');
    setArchived((prev) => new Set(prev).add(id));
    archiveOrder(id).then(
      () => load(viewRef.current),
      (err: unknown) => {
        setArchived((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        setNotice(`could not archive #${id}: ${messageOf(err)}`);
      },
    );
  }

  const entry = cache[keyOf(view.page, view.search)];
  const answer = entry?.answer;
  const pending = entry?.pending ?? false;
  const error = entry?.error;
  const rows = answer ? answer.rows.filter((row) => !archived.has(row.id)) : [];
  const pages = answer ? pagesOf(answer.total) : 0;

  let status = '';
  if (answer && pending) status = 'refreshing';
  else if (answer && error !== undefined) status = `could not refresh: ${error}`;

  return (
    <main>
      <input data-testid="search" value={view.search} onChange={onSearch} />
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
      <p data-testid="status">{status}</p>
      <p data-testid="notice">{notice}</p>

      <section data-testid="orders">
        {answer ? (
          rows.length === 0 ? (
            <p>no orders</p>
          ) : (
            <ul>
              {rows.map((row) => (
                <li key={row.id}>
                  <span data-testid="order">{`#${row.id} ${row.customer} ${amount(row.amount)}`}</span>
                  <button data-testid="archive" onClick={() => archive(row.id)}>
                    archive
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : error !== undefined ? (
          <p>{`could not load orders: ${error}`}</p>
        ) : (
          <p>loading orders</p>
        )}
      </section>

      {error !== undefined && (
        <button data-testid="retry" onClick={() => load(view)}>
          retry
        </button>
      )}

      <nav>
        <button
          data-testid="prev"
          disabled={view.page <= 1}
          onClick={() => show({ page: view.page - 1, search: view.search })}
        >
          prev
        </button>
        <span data-testid="pager">{answer ? `Page ${view.page} of ${pages}` : `Page ${view.page}`}</span>
        <button
          data-testid="next"
          disabled={!answer || view.page >= pages}
          onClick={() => show({ page: view.page + 1, search: view.search })}
        >
          next
        </button>
      </nav>
      <p data-testid="count">{answer ? countOf(answer.total) : ''}</p>
    </main>
  );
}
