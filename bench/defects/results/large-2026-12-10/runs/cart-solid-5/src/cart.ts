import { createMemo, createSignal } from "solid-js";
import { fetchCart, setQuantity } from "./api.js";
import type { CartLine } from "./api.js";

export type ShownLine = { id: number; title: string; price: number; quantity: number };

type Known = { quantity: number; seq: number };
type Choice = { quantity: number; change: number; acceptedAt: number | null };

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * The cart's state. The truth lives in plain variables so that a click always sees what the previous click
 * did; `version` tells the view that something changed.
 */
export function createCart() {
  const [version, setVersion] = createSignal(0);
  const changed = () => setVersion((v) => v + 1);

  // a counter that orders every event: a fetch asked at seq f reflects everything the server answered before f
  let clock = 0;
  let changes = 0;

  let lines: CartLine[] | null = null; // the last cart the server gave, in its order
  let lastApplied = -1; // seq of the fetch whose answer `lines` is
  let loadError: string | null = null; // the first load failed
  const known = new Map<number, Known>(); // the quantity the server last gave for each line
  const choices = new Map<number, Choice>(); // the user's latest choice, held until the cart read after its save
  const lastAccepted = new Map<number, number>(); // the latest change accepted for each line
  let saving = 0;
  let failure = "";

  const quantityOf = (id: number): number => {
    const choice = choices.get(id);
    if (choice) return choice.quantity;
    return known.get(id)?.quantity ?? 0;
  };

  /** asks for the cart; `byUser` (a load, retry or refresh) clears the last failure message */
  function load(byUser = true): void {
    const seq = ++clock;
    if (byUser) failure = "";
    loadError = null;
    changed();
    fetchCart().then(
      (cart) => {
        if (seq < lastApplied) return; // an older answer than the one on screen
        const previous = lines ?? [];
        const next = [...cart];
        // a line the user is still changing stays even if this answer lacks it
        previous.forEach((line, index) => {
          if (choices.has(line.id) && !next.some((l) => l.id === line.id)) {
            next.splice(Math.min(index, next.length), 0, line);
          }
        });
        lines = next;
        lastApplied = seq;
        for (const line of cart) {
          const k = known.get(line.id);
          if (!k || k.seq < seq) known.set(line.id, { quantity: line.quantity, seq });
        }
        for (const [id, choice] of choices) {
          if (choice.acceptedAt !== null && choice.acceptedAt < seq) choices.delete(id);
        }
        changed();
      },
      (err: unknown) => {
        if (lines === null) loadError = message(err);
        else failure = `could not refresh: ${message(err)}`;
        changed();
      },
    );
  }

  function change(id: number, by: number): void {
    const quantity = Math.max(0, quantityOf(id) + by);
    const current = ++changes;
    choices.set(id, { quantity, change: current, acceptedAt: null });
    saving++;
    failure = "";
    changed();
    setQuantity(id, quantity).then(
      (answer) => {
        saving--;
        const at = ++clock;
        if (current > (lastAccepted.get(id) ?? 0)) {
          lastAccepted.set(id, current);
          known.set(id, { quantity: answer.quantity, seq: at });
        }
        const choice = choices.get(id);
        if (choice && choice.change === current) choice.acceptedAt = at;
        changed();
        load(false);
      },
      (err: unknown) => {
        saving--;
        failure = `could not save: ${message(err)}`;
        const choice = choices.get(id);
        if (choice && choice.change === current) choices.delete(id);
        changed();
      },
    );
  }

  const view = createMemo(() => {
    version();
    const shown: ShownLine[] = [];
    for (const line of lines ?? []) {
      const quantity = quantityOf(line.id);
      if (quantity > 0) shown.push({ id: line.id, title: line.title, price: line.price, quantity });
    }
    return {
      loaded: lines !== null,
      loadError,
      lines: shown,
      total: shown.reduce((sum, l) => sum + l.price * l.quantity, 0),
      count: shown.reduce((sum, l) => sum + l.quantity, 0),
      status: saving > 0 ? "saving" : failure,
    };
  });

  return { view, load, change };
}
