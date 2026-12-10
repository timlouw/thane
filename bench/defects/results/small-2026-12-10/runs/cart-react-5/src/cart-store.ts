import { fetchCart, setQuantity } from './api.js';

type Product = { id: number; title: string; cents: number };
/** the server's last word on a line; `key` is the click sequence it answers (0 for a plain read) */
type Given = { quantity: number; key: number };
/** the user's latest choice on a line, with the sequence number of the click that made it */
type Choice = { quantity: number; seq: number };

export type CartView = {
  loaded: boolean;
  loadError: string | null;
  lines: { id: number; label: string }[];
  total: string;
  count: string;
  status: string;
};

const money = (cents: number) => `R${(cents / 100).toFixed(2)}`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createCartStore() {
  let products: Product[] = [];
  let loaded = false;
  let loadError: string | null = null;
  let failure: string | null = null;
  let saving = 0;
  let clickSeq = 0;
  let readToken = 0;
  let appliedToken = 0;
  let started = false;
  const choices = new Map<number, Choice>();
  const given = new Map<number, Given>();
  /** the latest click sequence whose save the server accepted, per line */
  const accepted = new Map<number, number>();
  const listeners = new Set<() => void>();

  const quantityOf = (id: number): number => choices.get(id)?.quantity ?? given.get(id)?.quantity ?? 0;

  function build(): CartView {
    const lines: CartView['lines'] = [];
    let total = 0;
    let count = 0;
    for (const p of products) {
      const quantity = quantityOf(p.id);
      if (quantity <= 0) continue;
      lines.push({ id: p.id, label: `${p.title} x${quantity} ${money(p.cents * quantity)}` });
      total += p.cents * quantity;
      count += quantity;
    }
    return {
      loaded,
      loadError,
      lines,
      total: `Total: ${money(total)}`,
      count: `${count} ${count === 1 ? 'item' : 'items'}`,
      status: saving > 0 ? 'saving' : (failure ?? ''),
    };
  }

  let view = build();
  function publish(): void {
    view = build();
    for (const listener of listeners) listener();
  }

  /** asks the server for the cart; the answer is applied unless a later-asked read has already been applied */
  function read(): void {
    const token = ++readToken;
    const covered = new Map(accepted);
    fetchCart().then(
      (lines) => {
        if (token < appliedToken) return;
        appliedToken = token;
        products = lines.map((l) => ({ id: l.id, title: l.title, cents: Math.round(l.price * 100) }));
        for (const l of lines) {
          const key = covered.get(l.id) ?? 0;
          const known = given.get(l.id);
          if (!known || key >= known.key) given.set(l.id, { quantity: l.quantity, key });
        }
        // a choice is settled once a read asked after its save was accepted has arrived
        for (const [id, choice] of choices) {
          if ((covered.get(id) ?? 0) >= choice.seq) choices.delete(id);
        }
        loaded = true;
        loadError = null;
        publish();
      },
      (e: unknown) => {
        if (loaded) failure = `could not refresh: ${messageOf(e)}`;
        else loadError = messageOf(e);
        publish();
      },
    );
  }

  function change(id: number, delta: 1 | -1): void {
    const next = quantityOf(id) + delta;
    if (next < 0) return;
    const seq = ++clickSeq;
    choices.set(id, { quantity: next, seq });
    failure = null;
    saving++;
    publish();
    setQuantity(id, next).then(
      (answer) => {
        saving--;
        accepted.set(id, Math.max(accepted.get(id) ?? 0, seq));
        const known = given.get(id);
        if (!known || seq >= known.key) given.set(id, { quantity: answer.quantity, key: seq });
        publish();
        read();
      },
      (e: unknown) => {
        saving--;
        if (choices.get(id)?.seq === seq) choices.delete(id);
        failure = `could not save: ${messageOf(e)}`;
        publish();
      },
    );
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getView: (): CartView => view,
    /** the first load; later calls do nothing, so a second mount does not ask again */
    start(): void {
      if (started) return;
      started = true;
      read();
    },
    retry(): void {
      loadError = null;
      publish();
      read();
    },
    refresh(): void {
      failure = null;
      publish();
      read();
    },
    change,
  };
}
