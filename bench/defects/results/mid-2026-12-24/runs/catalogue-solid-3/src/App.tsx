import { createMemo, createSignal, For, Show } from 'solid-js';
import { fetchProduct, fetchProducts, type Category } from './api.js';
import { createAnswer } from './createAnswer';

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];

const formatPrice = (price: number) => `R${price.toFixed(2)}`;

export default function App() {
  const [category, setCategory] = createSignal<Category>('all');
  const [listAttempt, setListAttempt] = createSignal(0);
  const [selected, setSelected] = createSignal<number | null>(null);
  const [detailAttempt, setDetailAttempt] = createSignal(0);

  const listRequest = createMemo(() => ({ category: category(), attempt: listAttempt() }));
  const list = createAnswer(
    listRequest,
    (request) => fetchProducts(request.category),
    // A selection that the newly shown rows do not contain is dropped.
    (rows) => setSelected((id) => (rows.some((row) => row.id === id) ? id : null)),
  );

  const detailRequest = createMemo(() => {
    const id = selected();
    return id === null ? null : { id, attempt: detailAttempt() };
  });
  const detail = createAnswer(detailRequest, (request) => fetchProduct(request.id));

  const rows = createMemo(() => {
    const answer = list();
    return answer.status === 'ready' ? answer.value : [];
  });
  const listMessage = () => {
    const answer = list();
    if (answer.status === 'loading') return `loading ${category()}`;
    if (answer.status === 'failed') return `list error: ${answer.message}`;
    return answer.value.length === 0 ? 'no products' : null;
  };

  const product = createMemo(() => {
    const answer = detail();
    return selected() !== null && answer.status === 'ready' ? answer.value : null;
  });
  const detailMessage = () => {
    const id = selected();
    if (id === null) return 'select a product';
    const answer = detail();
    if (answer.status === 'loading') return `loading #${id}`;
    if (answer.status === 'failed') return `detail error: ${answer.message}`;
    return answer.value === null ? `detail error: product #${id} not found` : null;
  };

  return (
    <main>
      <h1>Product catalogue</h1>

      <nav aria-label="Category">
        <For each={CATEGORIES}>
          {(name) => (
            <button
              type="button"
              data-testid={`category-${name}`}
              aria-pressed={category() === name ? 'true' : 'false'}
              onClick={() => setCategory(name)}
            >
              {name}
            </button>
          )}
        </For>
      </nav>

      <p data-testid="count">
        {rows().length} {rows().length === 1 ? 'product' : 'products'}
      </p>

      <section data-testid="list">
        <Show when={listMessage()}>{(message) => <p>{message()}</p>}</Show>
        <ul>
          <For each={rows()}>
            {(row) => (
              <li>
                <button
                  type="button"
                  data-testid="product"
                  aria-current={selected() === row.id ? 'true' : undefined}
                  onClick={() => setSelected(row.id)}
                >
                  {row.title} {formatPrice(row.price)}
                </button>
              </li>
            )}
          </For>
        </ul>
      </section>
      <Show when={list().status === 'failed'}>
        <button type="button" data-testid="retry-list" onClick={() => setListAttempt((n) => n + 1)}>
          Retry
        </button>
      </Show>

      <section data-testid="detail">
        <Show when={detailMessage()}>{(message) => <p>{message()}</p>}</Show>
        <Show when={product()}>
          {(shown) => (
            <>
              <h2>{shown().title}</h2>
              <p>{formatPrice(shown().price)}</p>
              <p>{shown().description}</p>
            </>
          )}
        </Show>
      </section>
      <Show when={selected() !== null}>
        <button type="button" data-testid="retry-detail" onClick={() => setDetailAttempt((n) => n + 1)}>
          Retry detail
        </button>
      </Show>
    </main>
  );
}
