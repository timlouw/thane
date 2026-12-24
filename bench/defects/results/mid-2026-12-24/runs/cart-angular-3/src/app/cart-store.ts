import { Service, computed, signal } from '@angular/core';
import { fetchCart, setQuantity } from '../api.js';
import type { CartLine } from '../api.js';

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * What the page shows is the server's cart with the user's unconfirmed choices laid over it.
 * Cart reads are numbered in the order they are asked, so that a late answer cannot undo a newer one.
 */
@Service()
export class CartStore {
  /** the cart as the server last gave it; null until a first read succeeds */
  private readonly server = signal<readonly CartLine[] | null>(null);
  /** quantities the user chose and no cart read has confirmed yet, by product id */
  private readonly choices = signal<ReadonlyMap<number, number>>(new Map());
  private readonly savesInAir = signal(0);
  private readonly failure = signal('');
  private readonly loadFailure = signal<string | null>(null);

  private readonly lineSaves = new Map<number, number>();
  private readonly latestSave = new Map<number, number>();
  /** the first read that is newer than the last accepted save of a line */
  private readonly trustedFrom = new Map<number, number>();
  private saveNumber = 0;
  private readsAsked = 0;
  private readShown = 0;

  readonly loaded = computed(() => this.server() !== null);
  readonly loadError = this.loadFailure.asReadonly();
  readonly lines = computed(() => {
    const choices = this.choices();
    return (this.server() ?? [])
      .map((line) => ({ ...line, quantity: choices.get(line.id) ?? line.quantity }))
      .filter((line) => line.quantity > 0);
  });
  readonly total = computed(() =>
    this.lines().reduce((sum, line) => sum + line.price * line.quantity, 0),
  );
  readonly count = computed(() => this.lines().reduce((sum, line) => sum + line.quantity, 0));
  readonly status = computed(() => (this.savesInAir() > 0 ? 'saving' : this.failure()));

  constructor() {
    void this.read();
  }

  retry(): void {
    this.loadFailure.set(null);
    void this.read();
  }

  refresh(): void {
    this.failure.set('');
    if (this.server() === null) this.loadFailure.set(null);
    void this.read();
  }

  async change(id: number, quantity: number): Promise<void> {
    const save = ++this.saveNumber;
    this.failure.set('');
    this.latestSave.set(id, save);
    this.lineSaves.set(id, (this.lineSaves.get(id) ?? 0) + 1);
    this.savesInAir.update((n) => n + 1);
    this.choices.update((choices) => new Map(choices).set(id, quantity));

    try {
      const saved = await setQuantity(id, quantity);
      this.trustedFrom.set(id, this.readsAsked + 1);
      this.server.update(
        (lines) =>
          lines?.map((line) => (line.id === id ? { ...line, quantity: saved.quantity } : line)) ??
          null,
      );
      this.settle(id);
      void this.read();
    } catch (error) {
      this.failure.set(`could not save: ${message(error)}`);
      // A declined latest choice goes back to the server's quantity; an earlier one changes nothing.
      if (this.latestSave.get(id) === save) this.drop([id]);
      this.settle(id);
    }
  }

  private settle(id: number): void {
    this.lineSaves.set(id, (this.lineSaves.get(id) ?? 1) - 1);
    this.savesInAir.update((n) => n - 1);
    this.release();
  }

  /** forgets the choices that have no save in the air and that a newer cart read has answered */
  private release(): void {
    this.drop(
      [...this.choices().keys()].filter(
        (id) => !this.lineSaves.get(id) && this.readShown >= (this.trustedFrom.get(id) ?? Infinity),
      ),
    );
  }

  private drop(ids: number[]): void {
    this.choices.update((choices) => {
      const rest = new Map(choices);
      for (const id of ids) rest.delete(id);
      return rest;
    });
  }

  private async read(): Promise<void> {
    const read = ++this.readsAsked;
    try {
      const answer = await fetchCart();
      if (read < this.readShown) return;
      this.readShown = read;
      this.server.set(this.merge(answer, read));
      this.loadFailure.set(null);
      this.release();
    } catch (error) {
      if (read < this.readShown) return;
      if (this.server() === null) this.loadFailure.set(message(error));
      else this.failure.set(`could not refresh: ${message(error)}`);
    }
  }

  private merge(answer: CartLine[], read: number): CartLine[] {
    const before = this.server() ?? [];
    const outdated = (id: number) => read < (this.trustedFrom.get(id) ?? 0);
    const merged = answer.map((line) => {
      const known = outdated(line.id) ? before.find((old) => old.id === line.id) : undefined;
      return known ? { ...line, quantity: known.quantity } : line;
    });
    // A line the user is still changing stays in its place, even if this answer lacks it.
    before.forEach((old, index) => {
      const missing = !merged.some((line) => line.id === old.id);
      if (missing && (this.choices().has(old.id) || outdated(old.id))) {
        merged.splice(index, 0, outdated(old.id) ? old : { ...old, quantity: 0 });
      }
    });
    return merged;
  }
}
