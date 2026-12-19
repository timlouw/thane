import { useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { archiveOrder, fetchOrders } from './api.js';

function Orders() {
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set());
  const [notice, setNotice] = useState('');

  const q = useQuery({
    queryKey: ['orders', page, search],
    queryFn: () => fetchOrders(page, search),
  });
  const data = q.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / 5)) : 0;
  const rows = data ? data.rows.filter((r) => !hidden.has(r.id)) : [];
  const message = q.error instanceof Error ? q.error.message : String(q.error);

  let status = '';
  if (data && q.isFetching) status = 'refreshing';
  else if (data && q.isError) status = `could not refresh: ${message}`;

  const archive = (id: number) => {
    setNotice('');
    setHidden((h) => new Set(h).add(id));
    archiveOrder(id).then(
      () => {
        void client.refetchQueries({ type: 'active' });
      },
      (e: unknown) => {
        setHidden((h) => {
          const n = new Set(h);
          n.delete(id);
          return n;
        });
        setNotice(`could not archive #${id}: ${e instanceof Error ? e.message : String(e)}`);
      },
    );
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
      <button
        data-testid="refresh"
        onClick={() => {
          setNotice('');
          void client.resetQueries({ queryKey: ['orders'] });
        }}
      >
        Refresh
      </button>
      <div data-testid="status">{status}</div>
      <div data-testid="notice">{notice}</div>
      {q.isError && !q.isFetching && (
        <button data-testid="retry" onClick={() => void q.refetch()}>
          Retry
        </button>
      )}
      <div data-testid="orders">
        {!data ? (
          q.isError && !q.isFetching ? (
            `could not load orders: ${message}`
          ) : (
            'loading orders'
          )
        ) : rows.length === 0 ? (
          'no orders'
        ) : (
          <ul>
            {rows.map((r) => (
              <li key={r.id}>
                <span data-testid="order">{`#${r.id} ${r.customer} R${r.amount.toFixed(2)}`}</span>
                <button data-testid="archive" onClick={() => archive(r.id)}>
                  Archive
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button data-testid="prev" disabled={page <= 1} onClick={() => setPage(page - 1)}>
        Prev
      </button>
      <button data-testid="next" disabled={!data || page >= pages} onClick={() => setPage(page + 1)}>
        Next
      </button>
      <div data-testid="pager">{data ? `Page ${page} of ${pages}` : `Page ${page}`}</div>
      <div data-testid="count">{data ? `${data.total} ${data.total === 1 ? 'order' : 'orders'}` : ''}</div>
    </div>
  );
}

export default function App() {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: 0 } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <Orders />
    </QueryClientProvider>
  );
}
