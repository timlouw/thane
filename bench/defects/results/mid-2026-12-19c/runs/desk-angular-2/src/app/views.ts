import { Component, computed, inject, input } from '@angular/core';
import { Desk } from './desk';

type Row = { id: number; subject: string; unread: boolean; starred: boolean };

@Component({
  selector: 'app-ticket-list',
  template: `
    @switch (desk.load().state) {
      @case ('loading') {
        <p>loading tickets</p>
      }
      @case ('error') {
        <p>tickets error: {{ errorMessage() }}</p>
        <button type="button" data-testid="retry-tickets" (click)="desk.retryTickets()">retry</button>
      }
      @default {
        @if (rows().length === 0) {
          <p>{{ empty() }}</p>
        } @else {
          <ul>
            @for (t of rows(); track t.id) {
              <li>
                <span data-testid="ticket" role="button" tabindex="0" (click)="desk.open(t.id)" (keydown.enter)="desk.open(t.id)">{{ label(t) }}</span>
                <button type="button" data-testid="star" (click)="desk.toggleStar(t.id)">{{ t.starred ? 'unstar' : 'star' }}</button>
              </li>
            }
          </ul>
        }
      }
    }
  `,
})
export class TicketList {
  protected readonly desk = inject(Desk);
  readonly rows = input.required<Row[]>();
  readonly empty = input.required<string>();
  protected readonly errorMessage = computed(() => {
    const l = this.desk.load();
    return l.state === 'error' ? l.message : '';
  });

  protected label(t: Row): string {
    const marks = [t.unread ? 'unread' : '', t.starred ? 'starred' : ''].filter((m) => m);
    return marks.length ? `${t.subject} (${marks.join(', ')})` : t.subject;
  }
}

@Component({
  selector: 'app-inbox',
  imports: [TicketList],
  template: `
    <div data-testid="inbox">
      <input data-testid="filter" aria-label="filter" [value]="desk.filter()" (input)="onInput($event)" />
      <app-ticket-list [rows]="rows()" empty="no tickets" />
    </div>
  `,
})
export class Inbox {
  protected readonly desk = inject(Desk);
  protected readonly rows = computed(() => {
    const f = this.desk.filter().toLowerCase();
    return this.desk.tickets().filter((t) => t.subject.toLowerCase().includes(f));
  });

  protected onInput(e: Event): void {
    this.desk.filter.set((e.target as HTMLInputElement).value);
  }
}

@Component({
  selector: 'app-starred',
  imports: [TicketList],
  template: `
    <div data-testid="starred">
      <app-ticket-list [rows]="rows()" empty="no starred tickets" />
    </div>
  `,
})
export class Starred {
  private readonly desk = inject(Desk);
  protected readonly rows = computed(() => this.desk.tickets().filter((t) => t.starred));
}

@Component({
  selector: 'app-ticket-view',
  template: `
    <div data-testid="ticket-view">
      <h2 data-testid="subject">{{ desk.current()?.subject }}</h2>
      @if (desk.current(); as t) {
        <button type="button" data-testid="star" (click)="desk.toggleStar(t.id)">{{ t.starred ? 'unstar' : 'star' }}</button>
      }
      @if (desk.nextId() !== null) {
        <button type="button" data-testid="next" (click)="desk.open(desk.nextId()!)">next</button>
      }
      <div data-testid="messages">
        @switch (desk.messages().state) {
          @case ('loading') {
            <p>loading messages</p>
          }
          @case ('error') {
            <p>messages error: {{ errorMessage() }}</p>
            <button type="button" data-testid="retry-messages" (click)="desk.retryMessages()">retry</button>
          }
          @default {
            @for (m of desk.shownMessages(); track $index) {
              <p data-testid="message">{{ m.author }}: {{ m.text }}</p>
            }
          }
        }
      </div>
    </div>
  `,
})
export class TicketView {
  protected readonly desk = inject(Desk);
  protected readonly errorMessage = computed(() => {
    const m = this.desk.messages();
    return m.state === 'error' ? m.message : '';
  });
}
