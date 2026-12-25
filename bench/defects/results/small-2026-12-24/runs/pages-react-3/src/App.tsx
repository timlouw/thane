import { useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { archiveOrder, fetchOrders } from './api.js';

const PER_PAGE = 5;
/** every query of the orders list starts with this key */
const ORDERS_KEY = ['orders'] as const;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export default function App() {
  // One client per mounted app. Answers are kept for good (no garbage collection), and a failed read is not retried
  // by the library: the page retries only when the user asks, or when the page is shown again.
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            gcTime: Infinity,
            refetchOnWindowFocus: false,
            refetchOnReconnect: false,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Orders />
    </QueryClientProvider>
  );
}

function Orders() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  /** ids archived, or being archived: they never show again */
  const [hidden, setHidden] = useState<ReadonlySet<number>>(() => new Set());
  const [notice, setNotice] = useState('');

  // One query per page and search: a kept answer is the query's data, and only the query for the page and search
  // shown is ever read here.
  const query = useQuery({
    queryKey: ['orders', search, page] as const,
    queryFn: ({ queryKey }) => fetchOrders(queryKey[2], queryKey[1]),
  });

  const shown = query.data;
  const failed = query.isError && !query.isFetching;
  const message = query.error ? messageOf(query.error) : '';
  const rows = shown ? shown.rows.filter((order) => !hidden.has(order.id)) : [];
  const pages = shown ? Math.max(1, Math.ceil(shown.total / PER_PAGE)) : 0;

  let status = '';
  if (shown && query.isFetching) status = 'refreshing';
  else if (shown && query.isError) status = `could not refresh: ${message}`;

  let body;
  if (!shown) body = <p>{failed ? `could not load orders: ${message}` : 'loading orders'}</p>;
  else if (rows.length === 0) body = <p>no orders</p>;
  else
    body = (
      <ul>
        {rows.map((order) => (
          <li key={order.id}>
            <span data-testid="order">{`#${order.id} ${order.customer} R${order.amount.toFixed(2)}`}</span>{' '}
            <button data-testid="archive" onClick={() => archive(order.id)}>
              archive
            </button>
          </li>
        ))}
      </ul>
    );

  function archive(id: number) {
    setNotice('');
    setHidden((previous) => new Set(previous).add(id));
    archiveOrder(id).then(
      () => {
        // the page shown at this moment is read again; the other kept answers are marked stale
        void queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
      },
      (error: unknown) => {
        setHidden((previous) => {
          const next = new Set(previous);
          next.delete(id);
          return next;
        });
        setNotice(`could not archive #${id}: ${messageOf(error)}`);
      },
    );
  }

  async function refresh() {
    setNotice('');
    await queryClient.cancelQueries({ queryKey: ORDERS_KEY });
    await queryClient.resetQueries({ queryKey: ORDERS_KEY });
  }

  return (
    <main>
      <input
        data-testid="search"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setPage(1);
        }}
      />
      <section data-testid="orders">{body}</section>
      {failed && (
        <button data-testid="retry" onClick={() => void query.refetch()}>
          retry
        </button>
      )}
      <p data-testid="status">{status}</p>
      <p data-testid="notice">{notice}</p>
      <nav>
        <button data-testid="prev" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
          prev
        </button>
        <span data-testid="pager">{shown ? `Page ${page} of ${pages}` : `Page ${page}`}</span>
        <button data-testid="next" disabled={!shown || page >= pages} onClick={() => setPage((p) => p + 1)}>
          next
        </button>
      </nav>
      <p data-testid="count">{shown ? `${shown.total} ${shown.total === 1 ? 'order' : 'orders'}` : ''}</p>
      <button data-testid="refresh" onClick={() => void refresh()}>
        refresh
      </button>
    </main>
  );
}
