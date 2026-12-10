import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Category } from './api.js';
import { CatalogueStore } from './store';
import type { State } from './store';

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const price = (n: number): string => `R${n.toFixed(2)}`;

function ListView({ state, store }: { state: State; store: CatalogueStore }) {
  const { list, category, selectedId } = state;
  if (list.status === 'loading') {
    return <div data-testid="list">{`loading ${category}`}</div>;
  }
  if (list.status === 'error') {
    return (
      <div>
        <div data-testid="list">{`list error: ${list.message}`}</div>
        <button type="button" data-testid="retry-list" onClick={store.retryList}>
          Retry
        </button>
      </div>
    );
  }
  if (list.products.length === 0) {
    return <div data-testid="list">no products</div>;
  }
  return (
    <ul data-testid="list">
      {list.products.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            data-testid="product"
            aria-current={p.id === selectedId ? 'true' : undefined}
            onClick={() => store.select(p.id)}
          >
            {`${p.title} ${price(p.price)}`}
          </button>
        </li>
      ))}
    </ul>
  );
}

function DetailView({ state, store }: { state: State; store: CatalogueStore }) {
  const { selectedId, detail } = state;
  if (selectedId === null) {
    return <div data-testid="detail">select a product</div>;
  }
  let body;
  if (detail.status === 'loading') {
    body = <div data-testid="detail">{`loading #${selectedId}`}</div>;
  } else if (detail.status === 'error') {
    body = <div data-testid="detail">{`detail error: ${detail.message}`}</div>;
  } else {
    const p = detail.product;
    body = (
      <div data-testid="detail">
        <h2>{p.title}</h2> <p>{price(p.price)}</p> <p>{p.description}</p>
      </div>
    );
  }
  return (
    <div>
      {body}
      <button type="button" data-testid="retry-detail" onClick={store.retryDetail}>
        Retry
      </button>
    </div>
  );
}

export default function App() {
  const [store] = useState(() => new CatalogueStore());
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);

  useEffect(() => {
    store.start();
  }, [store]);

  const count = state.list.status === 'ok' ? state.list.products.length : 0;

  return (
    <main>
      <nav>
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            data-testid={`category-${c}`}
            aria-pressed={c === state.category}
            onClick={() => store.setCategory(c)}
          >
            {c}
          </button>
        ))}
      </nav>
      <section>
        <ListView state={state} store={store} />
        <p data-testid="count">{`${count} ${count === 1 ? 'product' : 'products'}`}</p>
      </section>
      <section>
        <DetailView state={state} store={store} />
      </section>
    </main>
  );
}
