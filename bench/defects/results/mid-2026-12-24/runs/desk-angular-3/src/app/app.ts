import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Desk } from './desk';
import { TicketList } from './ticket-list';

@Component({
  selector: 'app-root',
  imports: [NgTemplateOutlet, TicketList],
  templateUrl: './app.html',
})
export class App {
  protected readonly desk = inject(Desk);
  protected readonly tab = signal<'inbox' | 'starred'>('inbox');
  protected readonly filter = signal('');

  protected readonly unreadCount = computed(
    () => this.desk.tickets()?.filter((ticket) => ticket.unread).length ?? 0,
  );
  protected readonly starredCount = computed(
    () => this.desk.tickets()?.filter((ticket) => ticket.starred).length ?? 0,
  );
  protected readonly inbox = computed(() => {
    const filter = this.filter().toLowerCase();
    return this.desk.tickets()?.filter((ticket) => ticket.subject.toLowerCase().includes(filter));
  });
  protected readonly starred = computed(() =>
    this.desk.tickets()?.filter((ticket) => ticket.starred),
  );

  /** the open ticket as the tickets have it now, and the one after it */
  protected readonly current = computed(() => {
    const id = this.desk.opening()?.id;
    const tickets = this.desk.tickets() ?? [];
    const index = tickets.findIndex((ticket) => ticket.id === id);
    return index < 0 ? null : { ticket: tickets[index], next: tickets[index + 1] };
  });

  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly openingNumber = computed(() => this.desk.opening()?.number);

  constructor() {
    // The button that opened a ticket is gone, so focus moves to the ticket's subject.
    effect(() => {
      if (this.openingNumber() !== undefined) this.heading()?.nativeElement.focus();
    });
  }

  protected show(tab: 'inbox' | 'starred'): void {
    this.desk.close();
    this.tab.set(tab);
  }
}
