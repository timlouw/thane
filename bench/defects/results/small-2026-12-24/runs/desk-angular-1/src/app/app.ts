import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';
import type { Message, Ticket } from '../api.js';

type View = 'inbox' | 'starred' | 'ticket';
type Field = 'starred' | 'unread';

/**
 * What the user chose for one mark of one ticket, until the server's answer shows it.
 * `value` is what the page shows; `inFlight` counts the saves not yet answered; `accepted` is the
 * stamp of the last accepted save (0 for none) and `acceptedValue` the value that save set.
 */
interface Overlay {
  readonly value: boolean;
  readonly inFlight: number;
  readonly accepted: number;
  readonly acceptedValue: boolean;
}

interface Messages {
  readonly status: 'loading' | 'loaded' | 'failed';
  readonly items: readonly Message[];
  readonly error: string;
}

const keyOf = (id: number, field: Field): string => `${id}:${field}`;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function withOverlays(ticket: Ticket, overlays: ReadonlyMap<string, Overlay>): Ticket {
  const starred = overlays.get(keyOf(ticket.id, 'starred'));
  const unread = overlays.get(keyOf(ticket.id, 'unread'));
  return {
    ...ticket,
    starred: starred ? starred.value : ticket.starred,
    unread: unread ? unread.value : ticket.unread,
  };
}

/** Drops the overlays that the answer to a read asked before save number `seen` was accepted already shows */
function dropSettled(overlays: ReadonlyMap<string, Overlay>, seen: number): ReadonlyMap<string, Overlay> {
  const kept = new Map<string, Overlay>();
  for (const [key, overlay] of overlays) {
    if (overlay.inFlight > 0 || overlay.accepted > seen) kept.set(key, overlay);
  }
  return kept;
}

@Component({
  selector: 'app-root',
  template: `
    <header>
      <h1>Support desk</h1>
      <p data-testid="unread-count">{{ unreadCount() }} unread</p>
      <p data-testid="starred-count">{{ starredCount() }} starred</p>
      <nav>
        <button
          data-testid="tab-inbox"
          type="button"
          [attr.aria-current]="view() === 'inbox' ? 'page' : null"
          (click)="showView('inbox')"
        >
          Inbox
        </button>
        <button
          data-testid="tab-starred"
          type="button"
          [attr.aria-current]="view() === 'starred' ? 'page' : null"
          (click)="showView('starred')"
        >
          Starred
        </button>
        <button data-testid="refresh" type="button" (click)="refresh()">Refresh</button>
      </nav>
      <p data-testid="notice" role="status">{{ notice() }}</p>
    </header>

    <main>
      @if (view() !== 'ticket') {
        <section [attr.data-testid]="view()">
          @if (view() === 'inbox') {
            <label>
              Filter tickets
              <input data-testid="filter" type="text" [value]="filter()" (input)="onFilter($event)" />
            </label>
          }
          @if (!loaded()) {
            @if (loadError(); as error) {
              <p>tickets error: {{ error }}</p>
              <button data-testid="retry-tickets" type="button" (click)="load()">Retry</button>
            } @else {
              <p>loading tickets</p>
            }
          } @else {
            @if (rows().length === 0) {
              <p>{{ view() === 'starred' ? 'no starred tickets' : 'no tickets' }}</p>
            }
            <ul>
              @for (ticket of rows(); track ticket.id) {
                <li>
                  <button data-testid="ticket" type="button" (click)="open(ticket.id)">{{ label(ticket) }}</button>
                  <button data-testid="star" type="button" (click)="toggleStar(ticket.id)">
                    {{ ticket.starred ? 'unstar' : 'star' }}
                  </button>
                </li>
              }
            </ul>
          }
        </section>
      } @else {
        <section data-testid="ticket-view">
          @if (openTicket(); as ticket) {
            <h2 data-testid="subject">{{ ticket.subject }}</h2>
            <button data-testid="star" type="button" (click)="toggleStar(ticket.id)">
              {{ ticket.starred ? 'unstar' : 'star' }}
            </button>
            @if (nextTicket(); as next) {
              <button data-testid="next" type="button" (click)="open(next.id)">Next ticket</button>
            }
          }
          <div data-testid="messages">
            @if (messages().status === 'loading') {
              <p>loading messages</p>
            }
            @if (messages().status === 'failed') {
              <p>messages error: {{ messages().error }}</p>
              <button data-testid="retry-messages" type="button" (click)="retryMessages()">Retry</button>
            }
            @if (messages().status === 'loaded') {
              <ul>
                @for (message of messages().items; track message.id) {
                  <li data-testid="message">{{ message.author }}: {{ message.text }}</li>
                }
                @for (reply of replies(); track $index) {
                  <li data-testid="message">{{ reply.author }}: {{ reply.text }}</li>
                }
              </ul>
            }
          </div>
        </section>
      }
    </main>
  `,
})
export class App {
  private readonly tickets = signal<readonly Ticket[] | null>(null);
  private readonly overlays = signal<ReadonlyMap<string, Overlay>>(new Map());

  readonly loadError = signal<string | null>(null);
  readonly notice = signal('');
  readonly view = signal<View>('inbox');
  readonly filter = signal('');
  readonly openId = signal<number | null>(null);
  readonly replies = signal<readonly Message[]>([]);
  readonly messages = signal<Messages>({ status: 'loading', items: [], error: '' });

  readonly loaded = computed(() => this.tickets() !== null);

  /** Every ticket as the page shows it: the server's last answer with the user's choices laid over it */
  private readonly shown = computed(() => {
    const overlays = this.overlays();
    return (this.tickets() ?? []).map((ticket) => withOverlays(ticket, overlays));
  });

  readonly unreadCount = computed(() => this.shown().filter((ticket) => ticket.unread).length);
  readonly starredCount = computed(() => this.shown().filter((ticket) => ticket.starred).length);
  readonly inboxRows = computed(() => {
    const text = this.filter().toLowerCase();
    return this.shown().filter((ticket) => ticket.subject.toLowerCase().includes(text));
  });
  readonly starredRows = computed(() => this.shown().filter((ticket) => ticket.starred));
  readonly rows = computed(() => (this.view() === 'starred' ? this.starredRows() : this.inboxRows()));
  readonly openTicket = computed(() => this.shown().find((ticket) => ticket.id === this.openId()) ?? null);
  readonly nextTicket = computed(() => {
    const list = this.shown();
    const index = list.findIndex((ticket) => ticket.id === this.openId());
    return index >= 0 && index + 1 < list.length ? list[index + 1]! : null;
  });

  private latestLoad = 0;
  private acceptedCount = 0;
  /** Counts the openings and closings of tickets; an answer for an older session is ignored */
  private session = 0;
  private closeFeed: (() => void) | null = null;

  constructor() {
    this.load();
    inject(DestroyRef).onDestroy(() => this.stopTicket());
  }

  label(ticket: Ticket): string {
    const marks: string[] = [];
    if (ticket.unread) marks.push('unread');
    if (ticket.starred) marks.push('starred');
    return marks.length > 0 ? `${ticket.subject} (${marks.join(', ')})` : ticket.subject;
  }

  onFilter(event: Event): void {
    this.filter.set((event.target as HTMLInputElement).value);
  }

  showView(view: 'inbox' | 'starred'): void {
    this.stopTicket();
    this.view.set(view);
  }

  refresh(): void {
    this.notice.set('');
    this.load();
  }

  /** Asks the server for the tickets again; the lists stay as they are until the answer arrives */
  load(): void {
    const sequence = ++this.latestLoad;
    const seen = this.acceptedCount;
    this.loadError.set(null);
    fetchTickets().then(
      (list) => {
        if (sequence !== this.latestLoad) return;
        this.tickets.set(list);
        this.overlays.update((overlays) => dropSettled(overlays, seen));
      },
      (error: unknown) => {
        if (sequence !== this.latestLoad) return;
        const message = messageOf(error);
        if (this.tickets() === null) this.loadError.set(message);
        else this.notice.set(`could not refresh: ${message}`);
      },
    );
  }

  toggleStar(id: number): void {
    this.notice.set('');
    const ticket = this.shown().find((item) => item.id === id);
    if (!ticket) return;
    const starred = !ticket.starred;
    this.choose(id, 'starred', starred);
    setStarred(id, starred).then(
      () => this.accept(id, 'starred', starred),
      (error: unknown) => this.decline(id, 'starred', `could not save star: ${messageOf(error)}`),
    );
  }

  open(id: number): void {
    this.stopTicket();
    const token = this.session;
    const ticket = this.shown().find((item) => item.id === id);
    this.openId.set(id);
    this.view.set('ticket');
    this.replies.set([]);
    this.messages.set({ status: 'loading', items: [], error: '' });
    if (ticket?.unread) {
      this.choose(id, 'unread', false);
      markRead(id).then(
        () => this.accept(id, 'unread', false),
        (error: unknown) => this.decline(id, 'unread', `could not mark read: ${messageOf(error)}`),
      );
    }
    this.askMessages(id, token);
    this.closeFeed = watchReplies(id, (reply) => {
      if (token === this.session) this.replies.update((replies) => [...replies, reply]);
    });
  }

  retryMessages(): void {
    const id = this.openId();
    if (id === null) return;
    this.messages.set({ status: 'loading', items: [], error: '' });
    this.askMessages(id, this.session);
  }

  /** Closes the open feed and forgets the open ticket */
  private stopTicket(): void {
    this.closeFeed?.();
    this.closeFeed = null;
    this.session++;
    this.openId.set(null);
  }

  private askMessages(id: number, token: number): void {
    fetchMessages(id).then(
      (items) => {
        if (token === this.session) this.messages.set({ status: 'loaded', items, error: '' });
      },
      (error: unknown) => {
        if (token === this.session) this.messages.set({ status: 'failed', items: [], error: messageOf(error) });
      },
    );
  }

  /** The user chose a value for a mark; the page shows it until the server's answer agrees */
  private choose(id: number, field: Field, value: boolean): void {
    const key = keyOf(id, field);
    this.overlays.update((overlays) => {
      const before = overlays.get(key);
      return new Map(overlays).set(key, {
        value,
        inFlight: (before?.inFlight ?? 0) + 1,
        accepted: before?.accepted ?? 0,
        acceptedValue: before?.acceptedValue ?? value,
      });
    });
  }

  private accept(id: number, field: Field, value: boolean): void {
    const key = keyOf(id, field);
    const stamp = ++this.acceptedCount;
    this.overlays.update((overlays) => {
      const before = overlays.get(key);
      if (!before) return overlays;
      return new Map(overlays).set(key, {
        ...before,
        inFlight: before.inFlight - 1,
        accepted: stamp,
        acceptedValue: value,
      });
    });
    this.load();
  }

  private decline(id: number, field: Field, notice: string): void {
    const key = keyOf(id, field);
    this.notice.set(notice);
    this.overlays.update((overlays) => {
      const before = overlays.get(key);
      if (!before) return overlays;
      const next = new Map(overlays);
      const inFlight = before.inFlight - 1;
      if (inFlight > 0) next.set(key, { ...before, inFlight });
      else if (before.accepted > 0) next.set(key, { ...before, inFlight: 0, value: before.acceptedValue });
      else next.delete(key);
      return next;
    });
  }
}
