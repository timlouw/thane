import { createEffect, createSignal, For, Show } from "solid-js";
import { fetchProduct, fetchProducts, type Category, type Product, type ProductDetail } from "./api.js";

// Every request (a list request, a detail request) gets its own token. An answer is stored under the token of
// the request that asked for it, and the page only ever shows the answer whose token is the current one, so an
// answer that arrives late, or after the user moved on, is kept out of sight and never shown.

type Answer<T> = { ok: true; value: T } | { ok: false; message: string };
type ListRequest = { token: number; category: Category };
type Selection = { product: number; token: number };

const CATEGORIES: Category[] = ["all", "mugs", "shirts"];

const price = (value: number) => `R${value.toFixed(2)}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export default function App() {
  let tokens = 0;
  const nextToken = () => ++tokens;

  const [listRequest, setListRequest] = createSignal<ListRequest>({ token: 0, category: "all" });
  const [listAnswers, setListAnswers] = createSignal<Record<number, Answer<Product[]>>>({});
  const [selection, setSelection] = createSignal<Selection | null>(null);
  const [detailAnswers, setDetailAnswers] = createSignal<Record<number, Answer<ProductDetail | null>>>({});

  // The list. Each request for a list is sent by this effect; the answer is stored under its token.
  createEffect(
    () => listRequest(),
    (request) => {
      fetchProducts(request.category).then(
        (products) => {
          setListAnswers((previous) => ({ ...previous, [request.token]: { ok: true, value: products } }));
          // The list now shows its rows: a selected product that is not among them is no longer selected.
          if (listRequest().token !== request.token) return;
          const chosen = selection();
          if (chosen && !products.some((product) => product.id === chosen.product)) setSelection(null);
        },
        (error: unknown) => {
          setListAnswers((previous) => ({ ...previous, [request.token]: { ok: false, message: messageOf(error) } }));
        },
      );
    },
  );

  // The detail. Each selection is sent by this effect; the answer is stored under the selection's token.
  createEffect(
    () => selection(),
    (chosen) => {
      if (!chosen) return;
      fetchProduct(chosen.product).then(
        (product) => {
          setDetailAnswers((previous) => ({ ...previous, [chosen.token]: { ok: true, value: product } }));
        },
        (error: unknown) => {
          setDetailAnswers((previous) => ({ ...previous, [chosen.token]: { ok: false, message: messageOf(error) } }));
        },
      );
    },
  );

  const askList = (category: Category) => setListRequest({ token: nextToken(), category });

  const chooseCategory = (category: Category) => {
    if (category !== listRequest().category) askList(category);
  };

  const retryList = () => askList(listRequest().category);

  const select = (product: number) => {
    if (selection()?.product !== product) setSelection({ product, token: nextToken() });
  };

  const retryDetail = () => {
    const chosen = selection();
    if (chosen) setSelection({ product: chosen.product, token: nextToken() });
  };

  // What the list shows now.
  const listAnswer = (): Answer<Product[]> | undefined => listAnswers()[listRequest().token];
  const rows = (): Product[] => {
    const answer = listAnswer();
    return answer?.ok ? answer.value : [];
  };
  const listError = (): string | null => {
    const answer = listAnswer();
    return answer && !answer.ok ? answer.message : null;
  };
  // The text the list shows instead of rows, or null when it shows rows.
  const listStatus = (): string | null => {
    const answer = listAnswer();
    if (!answer) return `loading ${listRequest().category}`;
    if (!answer.ok) return `list error: ${answer.message}`;
    return answer.value.length === 0 ? "no products" : null;
  };
  const countText = () => `${rows().length} ${rows().length === 1 ? "product" : "products"}`;

  // What the detail shows now.
  const detailView = () => {
    const chosen = selection();
    if (!chosen) return <p>select a product</p>;
    const answer = detailAnswers()[chosen.token];
    if (!answer) return <p>{`loading #${chosen.product}`}</p>;
    if (!answer.ok) return <p>{`detail error: ${answer.message}`}</p>;
    const product = answer.value;
    if (product === null) return <p>{`detail error: product #${chosen.product} not found`}</p>;
    return (
      <article>
        <h2>{product.title}</h2>
        <p>{price(product.price)}</p>
        <p>{product.description}</p>
      </article>
    );
  };

  return (
    <main>
      <div>
        <For each={CATEGORIES}>
          {(category) => (
            <button
              type="button"
              data-testid={`category-${category}`}
              aria-pressed={listRequest().category === category ? "true" : "false"}
              onClick={() => chooseCategory(category)}
            >
              {category}
            </button>
          )}
        </For>
      </div>

      <div data-testid="list">
        <Show when={listStatus() !== null}>
          <p>{listStatus()}</p>
        </Show>
        <ul>
          <For each={rows()}>
            {(product) => (
              <li>
                <button
                  type="button"
                  data-testid="product"
                  aria-current={selection()?.product === product.id ? "true" : undefined}
                  onClick={() => select(product.id)}
                >
                  {`${product.title} ${price(product.price)}`}
                </button>
              </li>
            )}
          </For>
        </ul>
      </div>
      <Show when={listError() !== null}>
        <button type="button" data-testid="retry-list" onClick={retryList}>
          Retry
        </button>
      </Show>

      <p data-testid="count">{countText()}</p>

      <div data-testid="detail">{detailView()}</div>
      <Show when={selection() !== null}>
        <button type="button" data-testid="retry-detail" onClick={retryDetail}>
          Retry
        </button>
      </Show>
    </main>
  );
}
