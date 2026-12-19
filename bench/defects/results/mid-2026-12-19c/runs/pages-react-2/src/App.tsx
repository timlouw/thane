import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { archiveOrder, fetchOrders } from './api.js';
import type { OrderPage } from './api.js';

type Entry = {
  data: OrderPage | null;
  applied: number;
  latest: number;
  state: 'pending' | 'ok' | 'failed';
  error: string;
};
type Cache = Record<string, Entry>;
type Action =
  | { type: 'start'; key: string; seq: number }
  | { type: 'ok'; key: string; seq: number; data: OrderPage }
  | { type: 'fail'; key: string; seq: number; error: string }
  | { type: 'clear' };

const keyOf = (page: number, search: string) => JSON.stringify([page, search]);
const blank: Entry = { data: null, applied: 0, latest: 0, state: 'pending', error: '' };

function reducer(cache: Cache, a: Action): Cache {
  if (a.type === 'clear') return {};
  const e = cache[a.key] ?? blank;
  if (a.type === 'start') {
    return { ...cache, [a.key]: { ...e, latest: a.seq, state: 'pending', error: '' } };
  }
  if (a.type === 'ok') {
    if (a.seq <= e.applied) return cache;
    return {
      ...cache,
      [a.key]: {
        ...e,
        data: a.data,
        applied: a.seq,
        state: a.seq >= e.latest ? 'ok' : e.state,
        error: a.seq >= e.latest ? '' : e.error,
      },
    };
  }
  if (a.seq < e.latest) return cache;
  return { ...cache, [a.key]: { ...e, state: 'failed', error: a.error } };
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [cache, dispatch] = useReducer(reducer, {});
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [hidden, setHidden] = useState<number[]>([]);
  const [notice, setNotice] = useState('');
  const seqRef = useRef(0);
  const epochRef = useRef(0);
  const shownRef = useRef({ page: 1, search: '' });

  const load = useCallback((p: number, s: string) => {
    const key = keyOf(p, s);
    const seq = ++seqRef.current;
    const epoch = epochRef.current;
    dispatch({ type: 'start', key, seq });
    fetchOrders(p, s).then(
      (data) => {
        if (epoch === epochRef.current) dispatch({ type: 'ok', key, seq, data });
      },
      (err: unknown) => {
        if (epoch === epochRef.current) dispatch({ type: 'fail', key, seq, error: msg(err) });
      },
    );
  }, []);

  useEffect(() => {
    shownRef.current = { page, search };
    load(page, search);
  }, [page, search, load]);

  const entry = cache[keyOf(page, search)];
  const data = entry?.data ?? null;
  const rows = data ? data.rows.filter((r) => !hidden.includes(r.id)) : [];
  const pages = data ? Math.max(1, Math.ceil(data.total / 5)) : 1;

  const onArchive = (id: number) => {
    setNotice('');
    setHidden((h) => [...h, id]);
    archiveOrder(id).then(
      () => load(shownRef.current.page, shownRef.current.search),
      (err: unknown) => {
        setHidden((h) => h.filter((x) => x !== id));
        setNotice(`could not archive #${id}: ${msg(err)}`);
      },
    );
  };

  const onRefresh = () => {
    epochRef.current++;
    dispatch({ type: 'clear' });
    setNotice('');
    load(page, search);
  };

  let status = '';
  if (data && entry) {
    if (entry.state === 'pending') status = 'refreshing';
    else if (entry.state === 'failed') status = `could not refresh: ${entry.error}`;
  }

  let body;
  if (data) {
    body =
      rows.length === 0 ? (
        <p>no orders</p>
      ) : (
        <ul>
          {rows.map((r) => (
            <li key={r.id}>
              <span data-testid="order">{`#${r.id} ${r.customer} R${r.amount.toFixed(2)}`}</span>
              <button data-testid="archive" onClick={() => onArchive(r.id)}>
                archive
              </button>
            </li>
          ))}
        </ul>
      );
  } else if (entry && entry.state === 'failed') {
    body = <p>{`could not load orders: ${entry.error}`}</p>;
  } else {
    body = <p>loading orders</p>;
  }

  return (
    <div>
      <input
        data-testid="search"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(1);
        }}
      />
      <button data-testid="refresh" onClick={onRefresh}>
        refresh
      </button>
      <div data-testid="orders">{body}</div>
      <div data-testid="status">{status}</div>
      {entry && entry.state === 'failed' && (
        <button data-testid="retry" onClick={() => load(page, search)}>
          retry
        </button>
      )}
      <div>
        <button data-testid="prev" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          prev
        </button>
        <span data-testid="pager">{data ? `Page ${page} of ${pages}` : `Page ${page}`}</span>
        <button data-testid="next" disabled={!data || page >= pages} onClick={() => setPage(page + 1)}>
          next
        </button>
      </div>
      <div data-testid="count">{data ? `${data.total} ${data.total === 1 ? 'order' : 'orders'}` : ''}</div>
      <div data-testid="notice">{notice}</div>
    </div>
  );
}
