import { fetchCart, setQuantity, type CartLine } from './api.js';

/** The user's latest choice for a line, shown until the server has been read after its save. */
type Choice = { quantity: number; save: number };

export type Snapshot = {
  /** null until the first successful read */
  lines: CartLine[] | null;
  loadError: string | null;
  status: string;
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createCartStore() {
  // One clock orders reads, saves and their answers.
  let clock = 0;
  let server: CartLine[] | null = null;
  /** when the read that `server` came from was asked */
  let serverReadAt = 0;
  let loadError: string | null = null;
  let failure = '';
  let saving = 0;
  let started = false;

  const choices = new Map<number, Choice>();
  const savesInAir = new Map<number, number>();
  /** the last accepted save of a line that no later read has covered yet */
  const accepted = new Map<number, { quantity: number; at: number }>();

  const listeners = new Set<() => void>();

  const build = (): Snapshot => ({
    lines:
      server &&
      server
        .map((line) => ({ ...line, quantity: choices.get(line.id)?.quantity ?? line.quantity }))
        .filter((line) => line.quantity > 0),
    loadError,
    status: saving > 0 ? 'saving' : failure,
  });
  let snapshot = build();

  const emit = () => {
    snapshot = build();
    listeners.forEach((listener) => listener());
  };

  /** Drops the choices whose saves have all answered and have been read back. */
  const settle = () => {
    for (const id of choices.keys()) {
      if (!savesInAir.get(id) && serverReadAt > (accepted.get(id)?.at ?? 0)) choices.delete(id);
    }
  };

  const applyRead = (answer: CartLine[], askedAt: number) => {
    if (askedAt < serverReadAt) return; // a newer read is already shown
    const next = answer.map((line) => {
      const save = accepted.get(line.id);
      return save && save.at > askedAt ? { ...line, quantity: save.quantity } : { ...line };
    });
    // A line this answer leaves out has quantity 0, but is remembered while a change to it is open.
    server?.forEach((old, index) => {
      if (next.some((line) => line.id === old.id)) return;
      const save = accepted.get(old.id);
      const newer = save && save.at > askedAt;
      if (newer || choices.has(old.id)) {
        next.splice(index, 0, { ...old, quantity: newer ? save.quantity : 0 });
      }
    });
    server = next;
    serverReadAt = askedAt;
    loadError = null;
    settle();
    for (const [id, save] of accepted) {
      if (save.at < askedAt && !choices.has(id)) accepted.delete(id);
    }
  };

  const read = () => {
    const askedAt = ++clock;
    fetchCart().then(
      (answer) => {
        applyRead(answer, askedAt);
        emit();
      },
      (error: unknown) => {
        if (server) failure = `could not refresh: ${messageOf(error)}`;
        else loadError = messageOf(error);
        emit();
      },
    );
  };

  const change = (id: number, delta: number) => {
    const shown = snapshot.lines?.find((line) => line.id === id);
    if (!shown) return;
    const quantity = shown.quantity + delta;
    const save = ++clock;
    choices.set(id, { quantity, save });
    savesInAir.set(id, (savesInAir.get(id) ?? 0) + 1);
    saving += 1;
    failure = '';
    emit();

    const answered = () => {
      saving -= 1;
      savesInAir.set(id, (savesInAir.get(id) ?? 1) - 1);
    };
    setQuantity(id, quantity).then(
      (result) => {
        answered();
        accepted.set(id, { quantity: result.quantity, at: ++clock });
        server = server && server.map((line) => (line.id === id ? { ...line, quantity: result.quantity } : line));
        read();
        emit();
      },
      (error: unknown) => {
        answered();
        // Only a declined latest choice is taken back; an earlier one is already replaced.
        if (choices.get(id)?.save === save) choices.delete(id);
        settle();
        failure = `could not save: ${messageOf(error)}`;
        emit();
      },
    );
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    /** the first load, asked once however often the effect runs */
    start() {
      if (started) return;
      started = true;
      read();
    },
    retry() {
      loadError = null;
      failure = '';
      emit();
      read();
    },
    refresh() {
      failure = '';
      emit();
      read();
    },
    change,
  };
}
