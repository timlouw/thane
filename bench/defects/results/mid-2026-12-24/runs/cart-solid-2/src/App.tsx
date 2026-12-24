import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from 'solid-js';
import { fetchCart, setQuantity, type CartLine } from './api.js';

/** What is known about a line the user has changed. */
type Edit = {
  /** the latest choice; undefined once that choice was declined */
  chosen: number | undefined;
  /** number of the latest change */
  version: number;
  /** saves of this line not yet answered */
  inAir: number;
  /** the last accepted save, and the number of the last cart read asked before its answer */
  accepted?: { quantity: number; after: number };
};

type State = {
  server: CartLine[] | undefined;
  /** number of the cart read that `server` came from */
  applied: number;
  loadError: string | undefined;
  edits: Record<number, Edit>;
  saving: number;
  failure: string | undefined;
};

/** The quantity a line shows: the user's choice until a cart read asked after its save has arrived. */
function shownQuantity(line: CartLine, edit: Edit | undefined, applied: number): number {
  if (!edit) return line.quantity;
  // an accepted save is newer than any cart read asked before it was accepted
  const newer = edit.accepted && applied <= edit.accepted.after ? edit.accepted : undefined;
  if (edit.chosen !== undefined && (edit.inAir > 0 || newer)) return edit.chosen;
  return newer ? newer.quantity : line.quantity;
}

const price = (value: number) => `R${value.toFixed(2)}`;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export default function App() {
  // `current` is always up to date; the signal is what the page renders from
  let current: State = {
    server: undefined,
    applied: 0,
    loadError: undefined,
    edits: {},
    saving: 0,
    failure: undefined,
  };
  const [state, setState] = createSignal<State>(current);
  const update = (patch: Partial<State>) => {
    current = { ...current, ...patch };
    setState(current);
  };
  const updateEdit = (id: number, edit: Edit, patch: Partial<State>) => {
    update({ ...patch, edits: { ...current.edits, [id]: edit } });
  };

  let reads = 0;
  const load = () => {
    const read = ++reads;
    fetchCart().then(
      (server) => {
        if (read > current.applied) update({ server, applied: read, loadError: undefined });
      },
      (error: unknown) => {
        if (read < current.applied) return;
        if (current.server) update({ failure: `could not refresh: ${message(error)}` });
        else update({ loadError: message(error) });
      },
    );
  };

  const change = (id: number, delta: number) => {
    const line = current.server?.find((l) => l.id === id);
    if (!line) return;
    const before = current.edits[id];
    const shown = shownQuantity(line, before, current.applied);
    const quantity = shown + delta;
    if (shown <= 0 || quantity < 0) return;
    const version = (before?.version ?? 0) + 1;
    updateEdit(
      id,
      { ...before, chosen: quantity, version, inAir: (before?.inAir ?? 0) + 1 },
      { saving: current.saving + 1, failure: undefined },
    );

    setQuantity(id, quantity).then(
      (saved) => {
        const edit = current.edits[id]!;
        updateEdit(
          id,
          { ...edit, inAir: edit.inAir - 1, accepted: { quantity: saved.quantity, after: reads } },
          { saving: current.saving - 1 },
        );
        load();
      },
      (error: unknown) => {
        const edit = current.edits[id]!;
        updateEdit(
          id,
          { ...edit, inAir: edit.inAir - 1, chosen: edit.version === version ? undefined : edit.chosen },
          { saving: current.saving - 1, failure: `could not save: ${message(error)}` },
        );
      },
    );
  };

  const refresh = () => {
    update({ failure: undefined });
    load();
  };

  const retry = () => {
    update({ loadError: undefined });
    load();
  };

  onSettled(() => {
    load();
  });

  const lines = createMemo(() => {
    const { server, edits, applied } = state();
    return (server ?? [])
      .map((line) => ({ ...line, quantity: shownQuantity(line, edits[line.id], applied) }))
      .filter((line) => line.quantity > 0);
  });
  const total = createMemo(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
  const count = createMemo(() => lines().reduce((sum, line) => sum + line.quantity, 0));

  return (
    <main>
      <h1>Cart</h1>
      <button data-testid="refresh" onClick={refresh}>
        refresh
      </button>
      <div data-testid="cart">
        <Switch
          fallback={
            <Show when={lines().length > 0} fallback={<p>cart is empty</p>}>
              <ul>
                <For each={lines()} keyed={(line) => line.id}>
                  {(line) => (
                    <li>
                      <span data-testid="line">
                        {`${line().title} x${line().quantity} ${price(line().price * line().quantity)}`}
                      </span>
                      <button data-testid="less" onClick={() => change(line().id, -1)}>
                        less
                      </button>
                      <button data-testid="more" onClick={() => change(line().id, 1)}>
                        more
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          }
        >
          <Match when={!state().server && state().loadError !== undefined}>
            <p>cart error: {state().loadError}</p>
            <button data-testid="retry-cart" onClick={retry}>
              retry
            </button>
          </Match>
          <Match when={!state().server}>
            <p>loading cart</p>
          </Match>
        </Switch>
      </div>
      <p data-testid="total">{`Total: ${price(total())}`}</p>
      <p data-testid="count">{`${count()} ${count() === 1 ? 'item' : 'items'}`}</p>
      <p data-testid="status">{state().saving > 0 ? 'saving' : (state().failure ?? '')}</p>
    </main>
  );
}
