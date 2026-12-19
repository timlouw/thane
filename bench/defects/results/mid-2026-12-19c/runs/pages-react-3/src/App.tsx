import { useEffect, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { archiveOrder, fetchOrders } from './api.js';

function Orders() {
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [hidden, setHidden] = useState<number[]>([]);
  const [notice, setNotice] = useState('');
  const shown = useRef({ page, search });
  useEffect(() => {
    shown.current = { page, search };
  }, [page, search]);

  const q = useQuery({
    queryKey: ['orders', page, search],
    queryFn: () => fetchOrders(page, search),
    staleTime: 0,
    gcTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const data = q.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / 5)) : 1;
  const rows = data ? data.rows.filter((r) => !hidden.includes(r.id)) : [];
  const errMsg = q.error instanceof Error ? q.error.message : String(q.error);

  let status = '';
  if (data && q.isFetching) status = 'refreshing';
  else if (data && q.isError) status = `could not refresh: ${errMsg}`;

  const archive = (id: number) => {
    setHidden((h) => [...h, id]);
    setNotice('');
    archiveOrder(id).then(
      () => {
        const s = shown.current;
        void client.refetchQueries({ queryKey: ['orders', s.page, s.search], exact: true });
      },
      (e: unknown) => {
        setHidden((h) => h.filter((x) => x !== id));
        setNotice(`could not archive #${id}: ${e instanceof Error ? e.message : String(e)}`);
      },
    );
  };

  const refresh = () => {
    setNotice('');
    void client.resetQueries({ queryKey: ['orders'] });
  };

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
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
      <div data-testid="status">{status}</div>
      <div data-testid="notice">{notice}</div>
      <div data-testid="orders">
        {!data && q.isError && <p>{`could not load orders: ${errMsg}`}</p>}
        {!data && !q.isError && <p>loading orders</p>}
        {data && rows.length === 0 && <p>no orders</p>}
        {data && rows.length > 0 && (
          <ul>
            {rows.map((r) => (
              <li key={r.id}>
                <span data-testid="order">{`#${r.id} ${r.customer} R${r.amount.toFixed(2)}`}</span>
                <button data-testid="archive" onClick={() => archive(r.id)}>
                  archive
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {q.isError && !q.isFetching && (
        <button data-testid="retry" onClick={() => void q.refetch()}>
          retry
        </button>
      )}
      <button data-testid="prev" disabled={page <= 1} onClick={() => setPage(page - 1)}>
        prev
      </button>
      <button data-testid="next" disabled={!data || page >= pages} onClick={() => setPage(page + 1)}>
        next
      </button>
      <span data-testid="pager">{data ? `Page ${page} of ${pages}` : `Page ${page}`}</span>
      <span data-testid="count">{data ? `${data.total} ${data.total === 1 ? 'order' : 'orders'}` : ''}</span>
    </div>
  );
}

export default function App() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <Orders />
    </QueryClientProvider>
  );
}
