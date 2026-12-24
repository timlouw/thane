import { createSignal } from 'solid-js';
import { fetchCart, setQuantity, type CartLine } from './api.js';

export type Phase = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready' };

/** A quantity the user chose that the server has not yet confirmed with a cart read. */
type Choice = {
  quantity: number;
  change: number;
  /** the number of the first read that may replace it; set when a save of the line is accepted */
  readAfter: number;
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createCart() {
  // The plain variables are the truth, so that handlers never read a value that has not flushed yet.
  // `publish` copies what the page shows into signals.
  let server: CartLine[] = [];
  const choices = new Map<number, Choice>();
  const savesInAir = new Map<number, number>();
  let changes = 0;
  let reads = 0;
  let applied = 0;
  let firstRead = 0;
  let loaded = false;

  const [phase, setPhase] = createSignal<Phase>({ kind: 'loading' });
  const [lines, setLines] = createSignal<CartLine[]>([]);
  const [saving, setSaving] = createSignal(false);
  const [failure, setFailure] = createSignal('');

  const shown = (line: CartLine) => choices.get(line.id)?.quantity ?? line.quantity;

  function publish() {
    for (const [id, choice] of choices) {
      if (!savesInAir.has(id) && applied >= choice.readAfter) choices.delete(id);
    }
    setLines(
      server.map((line) => ({ ...line, quantity: shown(line) })).filter((line) => line.quantity > 0),
    );
    setSaving(savesInAir.size > 0);
  }

  function accept(answer: CartLine[]) {
    const next = answer.slice();
    // A line with an unconfirmed choice stays on the page even if this answer leaves it out.
    server.forEach((line, index) => {
      if (choices.has(line.id) && !next.some((other) => other.id === line.id)) {
        next.splice(index, 0, { ...line, quantity: 0 });
      }
    });
    server = next;
  }

  /** Asks for the cart. An answer older than the one already taken is ignored. */
  function read(onFailure: (message: string, number: number) => void): number {
    const number = ++reads;
    fetchCart().then(
      (answer) => {
        if (number < applied) return;
        applied = number;
        accept(answer);
        loaded = true;
        publish();
        setPhase({ kind: 'ready' });
      },
      (error: unknown) => onFailure(messageOf(error), number),
    );
    return number;
  }

  const refreshFailed = (message: string) => setFailure(`could not refresh: ${message}`);

  function load() {
    firstRead = reads + 1;
    read((message, number) => {
      if (!loaded && number === firstRead) setPhase({ kind: 'error', message });
    });
  }

  return {
    phase,
    lines,
    status: () => (saving() ? 'saving' : failure()),
    load,
    retry() {
      setFailure('');
      setPhase({ kind: 'loading' });
      load();
    },
    refresh() {
      setFailure('');
      read(refreshFailed);
    },
    change(id: number, by: number) {
      const line = server.find((other) => other.id === id);
      if (!line || shown(line) <= 0) return;
      const quantity = shown(line) + by;
      const change = ++changes;
      choices.set(id, { quantity, change, readAfter: Infinity });
      savesInAir.set(id, (savesInAir.get(id) ?? 0) + 1);
      setFailure('');
      publish();

      const settled = () => {
        const left = (savesInAir.get(id) ?? 1) - 1;
        if (left > 0) savesInAir.set(id, left);
        else savesInAir.delete(id);
      };

      setQuantity(id, quantity).then(
        (saved) => {
          settled();
          server = server.map((other) =>
            other.id === id ? { ...other, quantity: saved.quantity } : other,
          );
          const number = read(refreshFailed);
          const choice = choices.get(id);
          if (choice) choice.readAfter = number;
          publish();
        },
        (error: unknown) => {
          settled();
          // Only the latest choice is put back: an older one is no longer on the page.
          if (choices.get(id)?.change === change) choices.delete(id);
          setFailure(`could not save: ${messageOf(error)}`);
          publish();
        },
      );
    },
  };
}
