// The reference cart in Angular 22: signals, and the requests as plain promises. What the server last said
// (`server`) is kept apart from what the user chose (`chosen`, by line): a chosen quantity shows over the server's
// until every save of the line has answered and the cart read after the last of them has arrived, so no answer in
// between can replace it. Each read is numbered, and an answer older than the one shown is dropped.
import { Component, computed, signal } from '@angular/core';
import { type CartLine, fetchCart, setQuantity } from '../api.js';

interface Chosen {
  quantity: number;
  /** saves of this line that have not answered */
  inAir: number;
  /** the quantity of the last save the server accepted, when there is one */
  accepted: number | null;
  /** the read that must arrive before the server's quantity shows again */
  awaits: number | null;
}

@Component({
  selector: 'app-root',
  template: `
    <p data-testid="status">{{ saving() ? 'saving' : failure() }}</p>
    <button data-testid="refresh" (click)="refresh()">refresh</button>
    <section data-testid="cart">
      @switch (first()) {
        @case ('loading') {
          <p>loading cart</p>
        }
        @case ('failed') {
          <p>
            cart error: {{ firstMessage() }}
            <button data-testid="retry-cart" (click)="retry()">retry</button>
          </p>
        }
        @default {
          @if (lines().length === 0) {
            <p>cart is empty</p>
          } @else {
            <ul>
              @for (line of lines(); track line.id) {
                <li>
                  <span data-testid="line">
                    {{ line.title }} x{{ line.quantity }} {{ price(line.price * line.quantity) }}
                  </span>
                  <button data-testid="more" (click)="change(line.id, line.quantity + 1)">+</button>
                  <button data-testid="less" (click)="change(line.id, line.quantity - 1)">-</button>
                </li>
              }
            </ul>
          }
        }
      }
    </section>
    <p data-testid="total">Total: {{ price(total()) }}</p>
    <p data-testid="count">{{ count() === 1 ? '1 item' : count() + ' items' }}</p>
  `,
})
export class App {
  protected readonly first = signal<'loading' | 'failed' | 'done'>('loading');
  protected readonly firstMessage = signal('');
  private readonly server = signal<CartLine[]>([]);
  private readonly chosen = signal<ReadonlyMap<number, Chosen>>(new Map());
  /** the message of the last failure, until the next change or refresh starts */
  protected readonly failure = signal('');
  /** reads asked, and the newest one shown */
  private reads = 0;
  private shownRead = 0;

  protected readonly lines = computed(() =>
    this.server()
      .map((line) => ({ ...line, quantity: this.chosen().get(line.id)?.quantity ?? line.quantity }))
      .filter((line) => line.quantity > 0),
  );
  protected readonly total = computed(() => this.lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
  protected readonly count = computed(() => this.lines().reduce((sum, line) => sum + line.quantity, 0));
  protected readonly saving = computed(() => [...this.chosen().values()].some((line) => line.inAir > 0));

  constructor() {
    this.read(true);
  }

  protected price(amount: number): string {
    return `R${amount.toFixed(2)}`;
  }

  protected retry(): void {
    this.first.set('loading');
    this.read(true);
  }

  protected refresh(): void {
    this.failure.set('');
    this.read(false);
  }

  protected change(id: number, quantity: number): void {
    const before = this.chosen().get(id);
    this.setChosen(id, {
      quantity,
      inAir: (before?.inAir ?? 0) + 1,
      accepted: before?.accepted ?? null,
      awaits: before?.awaits ?? null,
    });
    this.failure.set('');
    setQuantity(id, quantity).then(
      () => {
        const read = this.read(false);
        const line = this.chosen().get(id);
        if (line === undefined) return;
        this.setChosen(id, { ...line, inAir: line.inAir - 1, accepted: quantity, awaits: read });
      },
      (thrown: Error) => {
        this.failure.set(`could not save: ${thrown.message}`);
        const line = this.chosen().get(id);
        if (line === undefined) return;
        if (line.inAir > 1) this.setChosen(id, { ...line, inAir: line.inAir - 1 });
        else if (line.accepted !== null) this.setChosen(id, { ...line, inAir: 0, quantity: line.accepted });
        else this.setChosen(id, undefined);
      },
    );
  }

  /** Asks for the cart, and returns the number of the read */
  private read(first: boolean): number {
    const mine = ++this.reads;
    fetchCart().then(
      (lines) => {
        if (mine <= this.shownRead) return;
        this.shownRead = mine;
        // a line's choice is settled when its saves have answered and the read after the last of them arrived
        const chosen = new Map(
          [...this.chosen()].filter(([, line]) => !(line.inAir === 0 && line.awaits !== null && line.awaits <= mine)),
        );
        this.first.set('done');
        this.server.set(lines);
        this.chosen.set(chosen);
      },
      (thrown: Error) => {
        if (first) {
          this.first.set('failed');
          this.firstMessage.set(thrown.message);
        } else this.failure.set(`could not refresh: ${thrown.message}`);
      },
    );
    return mine;
  }

  private setChosen(id: number, line: Chosen | undefined): void {
    const chosen = new Map(this.chosen());
    if (line === undefined) chosen.delete(id);
    else chosen.set(id, line);
    this.chosen.set(chosen);
  }
}
