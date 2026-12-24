import { computed, Service, signal } from '@angular/core';
import type { CartLine } from '../api.js';
import { fetchCart, setQuantity } from '../api.js';

/** What is known about a line the user has changed. */
interface Change {
  /** Saves of this line still in the air. */
  readonly saving: number;
  /** Number of the latest save of this line. */
  readonly latest: number;
  /** The quantity the user chose, shown until a read confirms it; null once given up. */
  readonly choice: number | null;
  /** The last quantity an accepted save returned, and when it was accepted. */
  readonly accepted: { readonly quantity: number; readonly at: number } | null;
}

/**
 * Reads, saves and acceptances are numbered from one clock, so that it is known which
 * of a read and an accepted save is the newer.
 */
@Service()
export class CartStore {
  private clock = 0;
  private readonly server = signal<CartLine[] | null>(null);
  private readonly changes = signal<ReadonlyMap<number, Change>>(new Map());
  private readonly appliedRead = signal(0);
  private readonly savesInAir = signal(0);
  private readonly failure = signal('');
  readonly loadError = signal<string | null>(null);

  readonly loaded = computed(() => this.server() !== null);

  /** The lines as the page shows them, those at 0 left out. */
  readonly lines = computed(() =>
    (this.server() ?? [])
      .map((line) => {
        const change = this.changes().get(line.id);
        return { ...line, quantity: change?.choice ?? change?.accepted?.quantity ?? line.quantity };
      })
      .filter((line) => line.quantity > 0),
  );

  readonly count = computed(() => this.lines().reduce((sum, line) => sum + line.quantity, 0));
  readonly total = computed(() =>
    this.lines().reduce((sum, line) => sum + line.price * line.quantity, 0),
  );
  readonly status = computed(() => (this.savesInAir() > 0 ? 'saving' : this.failure()));

  async read(): Promise<void> {
    const at = ++this.clock;
    this.failure.set('');
    if (!this.loaded()) {
      this.loadError.set(null);
    }
    try {
      const answer = await fetchCart();
      // An answer to an older question than the one already shown says nothing new.
      if (at > this.appliedRead()) {
        this.apply(answer, at);
      }
    } catch (error) {
      if (!this.loaded()) {
        this.loadError.set(messageOf(error));
      } else if (at > this.appliedRead()) {
        this.failure.set(`could not refresh: ${messageOf(error)}`);
      }
    }
  }

  async change(id: number, by: 1 | -1): Promise<void> {
    const line = this.lines().find((shown) => shown.id === id);
    if (!line) {
      return;
    }
    const quantity = line.quantity + by;
    const save = ++this.clock;
    this.failure.set('');
    this.savesInAir.update((n) => n + 1);
    this.update(id, (change) => ({
      ...change,
      saving: change.saving + 1,
      latest: save,
      choice: quantity,
    }));

    try {
      const saved = await setQuantity(id, quantity);
      const at = ++this.clock;
      this.update(id, (change) => ({
        ...change,
        saving: change.saving - 1,
        accepted: { quantity: saved.quantity, at },
      }));
      void this.read();
    } catch (error) {
      this.failure.set(`could not save: ${messageOf(error)}`);
      this.update(id, (change) => ({
        ...change,
        saving: change.saving - 1,
        // Only a declined latest choice is taken back; a later one still stands.
        choice: change.latest === save ? null : change.choice,
      }));
      this.settle();
    } finally {
      this.savesInAir.update((n) => n - 1);
    }
  }

  private apply(answer: CartLine[], at: number): void {
    const next = [...answer];
    // A line the user is still changing stays in place even if this answer omits it.
    this.server()?.forEach((old, index) => {
      const change = this.changes().get(old.id);
      const held = change && (change.saving > 0 || (change.accepted?.at ?? 0) > at);
      if (held && !next.some((line) => line.id === old.id)) {
        next.splice(index, 0, { ...old, quantity: 0 });
      }
    });
    this.server.set(next);
    this.appliedRead.set(at);
    this.loadError.set(null);
    this.settle();
  }

  /** Drops what the latest applied read has overtaken. */
  private settle(): void {
    const read = this.appliedRead();
    this.changes.update((changes) => {
      const next = new Map<number, Change>();
      for (const [id, change] of changes) {
        const overtaken = (change.accepted?.at ?? 0) < read;
        const accepted = overtaken ? null : change.accepted;
        // With no save in the air, the choice stands only until a read newer than
        // the last acceptance has arrived.
        const choice = change.saving === 0 && overtaken && change.accepted ? null : change.choice;
        if (change.saving > 0 || accepted) {
          next.set(id, { ...change, accepted, choice });
        }
      }
      return next;
    });
  }

  private update(id: number, to: (change: Change) => Change): void {
    this.changes.update((changes) => {
      const current = changes.get(id) ?? { saving: 0, latest: 0, choice: null, accepted: null };
      return new Map(changes).set(id, to(current));
    });
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
