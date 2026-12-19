// The Ticket view. Its messages are a resource of the ticket's id, so another ticket asks again and drops the answer
// of the one before. The replies are a linkedSignal of the id, empty for each ticket opened, and the feed an effect
// of the id: its cleanup closes the feed when another ticket is opened and when the view goes.
import { Component, computed, effect, inject, input, linkedSignal, output, resource } from '@angular/core';
import { type Message, type Ticket, fetchMessages, watchReplies } from '../api.js';
import { Desk } from './desk';

@Component({
  selector: 'app-ticket-view',
  template: `
    <h2>
      <span data-testid="subject">{{ ticket().subject }}</span>
      <button data-testid="star" (click)="desk.star(ticket())">{{ ticket().starred ? 'unstar' : 'star' }}</button>
    </h2>
    <div data-testid="messages">
      @if (messages.isLoading()) {
        <p>loading messages</p>
      } @else if (messages.error(); as error) {
        <p>
          messages error: {{ error.message }}
          <button data-testid="retry-messages" (click)="messages.reload()">retry</button>
        </p>
      } @else if (messages.hasValue()) {
        <ul>
          @for (message of messages.value(); track message.id) {
            <li data-testid="message">{{ message.author }}: {{ message.text }}</li>
          }
          @for (reply of replies(); track $index) {
            <li data-testid="message">{{ reply.author }}: {{ reply.text }}</li>
          }
        </ul>
      }
    </div>
    @if (next(); as next) {
      <button data-testid="next" (click)="opened.emit(next)">next</button>
    }
  `,
})
export class TicketView {
  protected readonly desk = inject(Desk);
  readonly ticket = input.required<Ticket>();
  readonly next = input<Ticket>();
  readonly opened = output<Ticket>();

  // a computed, so that a new read of the tickets (a new ticket object of the same id) changes nothing here
  private readonly id = computed(() => this.ticket().id);
  protected readonly messages = resource({ params: this.id, loader: ({ params }) => fetchMessages(params) });
  protected readonly replies = linkedSignal<number, Message[]>({ source: this.id, computation: () => [] });

  constructor() {
    effect((onCleanup) => {
      const id = this.id();
      const close = watchReplies(id, (reply) => {
        // a reply of a feed that is closing belongs to the ticket before
        if (this.id() === id) this.replies.update((shown) => [...shown, reply]);
      });
      onCleanup(close);
    });
  }
}
