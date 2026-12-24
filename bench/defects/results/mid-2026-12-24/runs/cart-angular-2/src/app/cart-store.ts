import { computed, Service, signal } from '@angular/core';
import { CartLine, fetchCart, setQuantity } from '../api.js';

/** What a line shows instead of the server's cart while its changes are not yet read back. */
interface Hold {
  /** saves of this line still in the air */
  pending: number;
  /** number of the latest change of this line */
  latest: number;
  /** the latest choice, unless the server declined it */
  chosen?: number;
  /** the quantity of the last accepted save, until a later read arrives */
  accepted?: number;
  /** the first read that was asked after the last accepted save */
  after: number;
}

interface Failure {
  kind: 'save' | 'refresh';
  message: string;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

@Service()
export class CartStore {
  /** the cart the server last gave, or null before the first answer */
  private readonly server = signal<readonly CartLine[] | null>(null);
  private readonly holds = signal<ReadonlyMap<number, Hold>>(new Map());
  private readonly saving = signal(0);
  private readonly failure = signal<Failure | null>(null);
  private readonly firstError = signal<string | null>(null);
  /** reads are numbered, so that an older answer never replaces a newer one */
  private asked = 0;
  private applied = 0;

  readonly loaded = computed(() => this.server() !== null);
  readonly loadError = this.firstError.asReadonly();

  readonly lines = computed(() => {
    const holds = this.holds();
    return (this.server() ?? [])
      .map((line) => {
        const hold = holds.get(line.id);
        return { ...line, quantity: hold?.chosen ?? hold?.accepted ?? line.quantity };
      })
      .filter((line) => line.quantity > 0);
  });

  readonly total = computed(() =>
    this.lines().reduce((sum, line) => sum + line.price * line.quantity, 0),
  );

  readonly count = computed(() => this.lines().reduce((sum, line) => sum + line.quantity, 0));

  readonly status = computed(() => {
    if (this.saving() > 0) return 'saving';
    const failure = this.failure();
    return failure ? `could not ${failure.kind}: ${failure.message}` : '';
  });

  refresh(): void {
    this.failure.set(null);
    void this.read();
  }

  async change(id: number, quantity: number): Promise<void> {
    const version = (this.holds().get(id)?.latest ?? 0) + 1;
    this.failure.set(null);
    this.saving.update((n) => n + 1);
    this.updateHold(id, (hold) => ({
      ...hold,
      pending: hold.pending + 1,
      latest: version,
      chosen: quantity,
    }));

    try {
      const saved = await setQuantity(id, quantity);
      this.saving.update((n) => n - 1);
      this.updateHold(id, (hold) => ({
        ...hold,
        pending: hold.pending - 1,
        accepted: saved.quantity,
        after: this.asked + 1,
      }));
      // A newer read replaces an earlier failed one, but not the news of a declined save.
      if (this.failure()?.kind === 'refresh') this.failure.set(null);
      void this.read();
    } catch (error) {
      this.saving.update((n) => n - 1);
      this.updateHold(id, (hold) => ({
        ...hold,
        pending: hold.pending - 1,
        chosen: hold.latest === version ? undefined : hold.chosen,
      }));
      this.failure.set({ kind: 'save', message: messageOf(error) });
    }
  }

  private async read(): Promise<void> {
    const number = ++this.asked;
    if (!this.loaded()) this.firstError.set(null);

    try {
      const cart = await fetchCart();
      if (number <= this.applied) return;
      this.applied = number;
      this.firstError.set(null);
      this.holds.update((holds) => this.release(holds));
      this.server.update((old) => this.merge(old ?? [], cart));
    } catch (error) {
      if (this.loaded()) {
        if (number > this.applied) {
          this.failure.set({ kind: 'refresh', message: messageOf(error) });
        }
      } else if (number === this.asked) {
        this.firstError.set(messageOf(error));
      }
    }
  }

  /** A line that is still held keeps its place when an answer leaves it out. */
  private merge(old: readonly CartLine[], cart: readonly CartLine[]): CartLine[] {
    const merged = [...cart];
    old.forEach((line, index) => {
      if (this.holds().has(line.id) && !cart.some((other) => other.id === line.id)) {
        merged.splice(index, 0, { ...line, quantity: 0 });
      }
    });
    return merged;
  }

  private updateHold(id: number, change: (hold: Hold) => Hold): void {
    this.holds.update((holds) => {
      const hold = holds.get(id) ?? { pending: 0, latest: 0, after: 0 };
      return this.release(new Map(holds).set(id, change(hold)));
    });
  }

  /** Drops what the reads applied so far have made needless. */
  private release(holds: ReadonlyMap<number, Hold>): ReadonlyMap<number, Hold> {
    const kept = new Map<number, Hold>();
    for (const [id, hold] of holds) {
      const read = this.applied >= hold.after;
      const next: Hold = {
        ...hold,
        accepted: read ? undefined : hold.accepted,
        chosen: read && hold.pending === 0 ? undefined : hold.chosen,
      };
      if (next.pending > 0 || next.chosen !== undefined || next.accepted !== undefined) {
        kept.set(id, next);
      }
    }
    return kept;
  }
}
