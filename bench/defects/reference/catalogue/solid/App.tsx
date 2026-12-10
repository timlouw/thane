// The reference catalogue in Solid 2.0. Each answer is an async memo of what it is asked for: when the category or
// the selection changes the memo runs again, and the answer of the run before is dropped. What is loading shows
// in a <Loading> fallback and a failure in an <Errored> one.
import { createEffect, createMemo, createSignal, Errored, For, isPending, Loading, refresh, Show } from 'solid-js';
import { type Category, fetchProduct, fetchProducts } from './api.js';

const CATEGORIES: Category[] = ['all', 'mugs', 'shirts'];
const price = (amount: number): string => `R${amount.toFixed(2)}`;
const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

export default function App() {
  const [category, setCategory] = createSignal<Category>('all');
  const [selected, setSelected] = createSignal<number>();
  const products = createMemo(() => fetchProducts(category()));
  const detail = createMemo(async () => {
    const id = selected();
    if (id === undefined) return undefined;
    const product = await fetchProduct(id);
    if (product === null) throw new Error(`product #${id} not found`);
    return product;
  });

  // The selection follows the list: a product the rows of a new answer do not have is no longer selected. While
  // the list loads the effect waits, and a failure is the list's to show
  createEffect(() => products(), {
    effect: (rows) => {
      setSelected((id) => (rows.some((product) => product.id === id) ? id : undefined));
    },
    error: () => {},
  });

  // A <Loading> that has shown its content keeps it while the content loads again. `on` is what makes it show its
  // fallback again: reading isPending() there does so each time the memo starts loading, a retry included
  return (
    <main>
      <nav>
        <For each={CATEGORIES}>
          {(name) => (
            <button data-testid={`category-${name}`} onClick={() => setCategory(name)}>
              {name}
            </button>
          )}
        </For>
      </nav>
      <p data-testid="count">
        <Loading on={isPending(() => products())} fallback="0 products">
          {/* The fallback takes the error so that a development build does not log it: the list shows it */}
          <Errored fallback={(_error) => '0 products'}>
            {products().length === 1 ? '1 product' : `${products().length} products`}
          </Errored>
        </Loading>
      </p>
      <section data-testid="list">
        <Loading on={isPending(() => products())} fallback={<p>loading {category()}</p>}>
          <Errored
            fallback={(error, reset) => (
              <p>
                list error: {message(error())}{' '}
                <button data-testid="retry-list" onClick={reset}>
                  retry
                </button>
              </p>
            )}
          >
            <ul>
              <For each={products()} fallback={<p>no products</p>}>
                {(product) => (
                  <li
                    data-testid="product"
                    aria-current={product.id === selected() ? 'true' : undefined}
                    onClick={() => setSelected(product.id)}
                  >
                    {product.title} {price(product.price)}
                  </li>
                )}
              </For>
            </ul>
          </Errored>
        </Loading>
      </section>
      <section data-testid="detail">
        <Show when={selected() !== undefined} fallback={<p>select a product</p>}>
          <Loading on={isPending(() => detail())} fallback={<p>loading #{selected()}</p>}>
            <Errored fallback={(error) => <p>detail error: {message(error())}</p>}>
              <Show when={detail()}>
                {(product) => (
                  <>
                    <h2>{product().title}</h2>
                    <p>{price(product().price)}</p>
                    <p>{product().description}</p>
                  </>
                )}
              </Show>
            </Errored>
          </Loading>
          <button data-testid="retry-detail" onClick={() => refresh(detail)}>
            retry
          </button>
        </Show>
      </section>
    </main>
  );
}
