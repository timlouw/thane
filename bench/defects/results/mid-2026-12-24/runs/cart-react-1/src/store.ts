import { fetchCart, setQuantity, type CartLine } from './api.js';

interface Line {
  id: number;
  title: string;
  price: number;
  /** the quantity the server last gave */
  server: number;
  /** the user's choice, shown until a cart read after its save arrives */
  choice: number | null;
  saves: number;
  latestSave: number;
  acceptedAt: number;
  readAt: number;
}

export interface Snapshot {
  /** null until a cart has arrived */
  lines: CartLine[] | null;
  loadError: string | null;
  status: string;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createCartStore() {
  let lines: Line[] | null = null;
  let loadError: string | null = null;
  let failure = '';
  let saving = 0;
  let clock = 0;
  let appliedRead = 0;
  let started = false;
  let snapshot: Snapshot = { lines: null, loadError: null, status: '' };
  const listeners = new Set<() => void>();

  function emit() {
    snapshot = {
      lines:
        lines &&
        lines.map((l) => ({ id: l.id, title: l.title, price: l.price, quantity: l.choice ?? l.server })),
      loadError,
      status: saving > 0 ? 'saving' : failure,
    };
    listeners.forEach((listener) => listener());
  }

  function release(line: Line) {
    if (line.saves === 0 && line.readAt > line.acceptedAt) line.choice = null;
  }

  function apply(read: number, cart: CartLine[]) {
    // an older question's answer must not replace a newer one
    if (read < appliedRead) return;
    appliedRead = read;
    const known = new Map((lines ?? []).map((l) => [l.id, l]));
    const next: Line[] = cart.map(({ id, title, price, quantity }) => {
      const line = known.get(id) ?? {
        id, title, price, server: quantity, choice: null, saves: 0, latestSave: 0, acceptedAt: 0, readAt: 0,
      };
      line.title = title;
      line.price = price;
      if (read > line.acceptedAt) {
        line.server = quantity;
        line.readAt = read;
        release(line);
      }
      return line;
    });
    // lines the answer leaves out keep their place, at quantity 0
    const given = new Set(cart.map((l) => l.id));
    (lines ?? []).forEach((line, index) => {
      if (given.has(line.id)) return;
      if (read > line.acceptedAt) {
        line.server = 0;
        line.readAt = read;
        release(line);
      }
      next.splice(index, 0, line);
    });
    lines = next;
    loadError = null;
  }

  function read(kind: 'load' | 'refresh') {
    const asked = ++clock;
    failure = '';
    if (kind === 'load') loadError = null;
    emit();
    fetchCart().then(
      (cart) => {
        apply(asked, cart);
        emit();
      },
      (error: unknown) => {
        if (kind === 'refresh') failure = `could not refresh: ${messageOf(error)}`;
        else if (lines === null) loadError = messageOf(error);
        emit();
      },
    );
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    start() {
      if (started) return;
      started = true;
      read('load');
    },
    retry: () => read('load'),
    refresh: () => read('refresh'),
    change(id: number, delta: number) {
      const line = lines?.find((l) => l.id === id);
      if (!line) return;
      const quantity = (line.choice ?? line.server) + delta;
      if (quantity < 0) return;
      const save = ++clock;
      line.choice = quantity;
      line.latestSave = save;
      line.saves += 1;
      saving += 1;
      failure = '';
      emit();
      setQuantity(id, quantity).then(
        (saved) => {
          line.saves -= 1;
          saving -= 1;
          line.server = saved.quantity;
          line.acceptedAt = ++clock;
          read('refresh');
        },
        (error: unknown) => {
          line.saves -= 1;
          saving -= 1;
          failure = `could not save: ${messageOf(error)}`;
          if (line.latestSave === save) line.choice = null;
          else release(line);
          emit();
        },
      );
    },
  };
}
