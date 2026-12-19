// The naive orders: what a first try gives. It passes the checker and the visible tests, and has the defects the
// hidden tests look for: every answer is shown when it arrives, whichever page it is for; one flag says a read is in
// the air and one message says a read failed, whichever page they are of; an archive takes the row out of what is
// shown and nowhere else; and a refresh reads the page again without dropping what was kept.
import { useEffect, useRef, useState } from 'react';
import { type OrderPage, archiveOrder, fetchOrders } from './api.js';

const amount = (value: number): string => `R${value.toFixed(2)}`;

export default function App() {
  const cache = useRef(new Map<string, OrderPage>());
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<OrderPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const load = (p: number, s: string) => {
    const key = `${p}:${s}`;
    setData(cache.current.get(key) ?? null);
    setLoading(true);
    fetchOrders(p, s)
      .then((answer) => {
        cache.current.set(key, answer);
        setData(answer);
        setError(null);
      })
      .catch((thrown: Error) => setError(thrown.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchOrders(1, '')
      .then((answer) => {
        cache.current.set('1:', answer);
        setData(answer);
      })
      .catch((thrown: Error) => setError(thrown.message))
      .finally(() => setLoading(false));
  }, []);

  const go = (p: number, s: string) => {
    setPage(p);
    setSearch(s);
    load(p, s);
  };

  const archive = async (id: number) => {
    const before = data;
    setNotice('');
    setData((shown) => shown && { ...shown, rows: shown.rows.filter((order) => order.id !== id) });
    try {
      await archiveOrder(id);
      load(page, search);
    } catch (thrown) {
      setData(before);
      setNotice(`could not archive #${id}: ${(thrown as Error).message}`);
    }
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / 5)) : 0;
  const status = data && loading ? 'refreshing' : data && error ? `could not refresh: ${error}` : '';

  return (
    <main>
      <input data-testid="search" value={search} onChange={(event) => go(1, event.target.value)} />
      <button data-testid="refresh" onClick={() => load(page, search)}>
        refresh
      </button>
      <p data-testid="status">{status}</p>
      <p data-testid="notice">{notice}</p>
      <section data-testid="orders">
        {data ? (
          data.rows.length === 0 ? (
            <p>no orders</p>
          ) : (
            <ul>
              {data.rows.map((order) => (
                <li key={order.id}>
                  <span data-testid="order">
                    #{order.id} {order.customer} {amount(order.amount)}
                  </span>
                  <button data-testid="archive" onClick={() => archive(order.id)}>
                    archive
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : error ? (
          <p>could not load orders: {error}</p>
        ) : (
          <p>loading orders</p>
        )}
      </section>
      {error && (
        <button data-testid="retry" onClick={() => load(page, search)}>
          retry
        </button>
      )}
      <button data-testid="prev" disabled={page <= 1} onClick={() => go(page - 1, search)}>
        prev
      </button>
      <span data-testid="pager">{data ? `Page ${page} of ${pages}` : `Page ${page}`}</span>
      <button data-testid="next" disabled={!data || page >= pages} onClick={() => go(page + 1, search)}>
        next
      </button>
      <p data-testid="count">{data ? (data.total === 1 ? '1 order' : `${data.total} orders`) : ''}</p>
    </main>
  );
}
