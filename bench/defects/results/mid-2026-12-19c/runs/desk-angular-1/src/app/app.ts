import { Component, computed, signal, type WritableSignal } from '@angular/core';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';
import type { Message, Ticket } from '../api.js';

interface Choice {
  value: boolean;
  pending: number;
  minSeq: number | null;
  lastOk: boolean | null;
}
type Choices = Record<number, Choice>;
type View = { kind: 'inbox' } | { kind: 'starred' } | { kind: 'ticket'; id: number };

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

@Component({
  selector: 'app-root',
  template: `
    <header>
      <span data-testid="unread-count">{{ unreadCount() }} unread</span>
      <span data-testid="starred-count">{{ starredCount() }} starred</span>
      <button type="button" data-testid="tab-inbox" (click)="showInbox()">Inbox</button>
      <button type="button" data-testid="tab-starred" (click)="showStarred()">Starred</button>
      <button type="button" data-testid="refresh" (click)="refresh()">Refresh</button>
      <p data-testid="notice">{{ notice() }}</p>
    </header>

    @switch (view().kind) {
      @case ('inbox') {
        <section data-testid="inbox">
          <label>Filter <input data-testid="filter" [value]="filter()" (input)="onFilter($event)" /></label>
          @if (loadingTickets()) {
            <p>loading tickets</p>
          } @else if (ticketsError() !== null) {
            <p>tickets error: {{ ticketsError() }}</p>
            <button type="button" data-testid="retry-tickets" (click)="loadTickets()">Retry</button>
          } @else if (filtered().length === 0) {
            <p>no tickets</p>
          } @else {
            <ul>
              @for (t of filtered(); track t.id) {
                <li>
                  <button type="button" data-testid="ticket" (click)="open(t.id)">{{ label(t) }}</button>
                  <button type="button" data-testid="star" (click)="toggleStar(t)">
                    {{ t.starred ? 'unstar' : 'star' }}
                  </button>
                </li>
              }
            </ul>
          }
        </section>
      }
      @case ('starred') {
        <section data-testid="starred">
          @if (loadingTickets()) {
            <p>loading tickets</p>
          } @else if (ticketsError() !== null) {
            <p>tickets error: {{ ticketsError() }}</p>
            <button type="button" data-testid="retry-tickets" (click)="loadTickets()">Retry</button>
          } @else if (starredList().length === 0) {
            <p>no starred tickets</p>
          } @else {
            <ul>
              @for (t of starredList(); track t.id) {
                <li>
                  <button type="button" data-testid="ticket" (click)="open(t.id)">{{ label(t) }}</button>
                  <button type="button" data-testid="star" (click)="toggleStar(t)">
                    {{ t.starred ? 'unstar' : 'star' }}
                  </button>
                </li>
              }
            </ul>
          }
        </section>
      }
      @case ('ticket') {
        <section data-testid="ticket-view">
          @if (current(); as t) {
            <h2 data-testid="subject">{{ t.subject }}</h2>
            <button type="button" data-testid="star" (click)="toggleStar(t)">
              {{ t.starred ? 'unstar' : 'star' }}
            </button>
          }
          <div data-testid="messages">
          @if (messagesError() !== null) {
            <p>messages error: {{ messagesError() }}</p>
            <button type="button" data-testid="retry-messages" (click)="loadMessages()">Retry</button>
          } @else if (loadingMessages()) {
            <p>loading messages</p>
          } @else {
            @for (m of messages(); track m.id) {
              <p data-testid="message">{{ m.author }}: {{ m.text }}</p>
            }
          }
          @if (loadingMessages() || messagesError() !== null) {
            <!-- replies wait until the messages have loaded -->
          } @else {
            @for (m of replies(); track $index) {
              <p data-testid="message">{{ m.author }}: {{ m.text }}</p>
            }
          }
          </div>
          @if (nextId() !== null) {
            <button type="button" data-testid="next" (click)="openNext()">Next</button>
          }
        </section>
      }
    }
  `,
})
export class App {
  protected readonly view = signal<View>({ kind: 'inbox' });
  protected readonly filter = signal('');
  protected readonly notice = signal('');

  private readonly server = signal<Ticket[] | null>(null);
  protected readonly ticketsError = signal<string | null>(null);
  protected readonly loadingTickets = signal(true);
  private readonly starChoices = signal<Choices>({});
  private readonly readChoices = signal<Choices>({});
  private fetchSeq = 0;
  private appliedSeq = 0;

  protected readonly messages = signal<Message[]>([]);
  protected readonly replies = signal<Message[]>([]);
  protected readonly loadingMessages = signal(false);
  protected readonly messagesError = signal<string | null>(null);
  private messagesToken = 0;
  private closeFeed: (() => void) | null = null;

  protected readonly tickets = computed<Ticket[]>(() => {
    const base = this.server() ?? [];
    const stars = this.starChoices();
    const reads = this.readChoices();
    return base.map((t) => ({
      ...t,
      starred: stars[t.id] ? stars[t.id].value : t.starred,
      unread: reads[t.id] ? reads[t.id].value : t.unread,
    }));
  });
  protected readonly unreadCount = computed(() => this.tickets().filter((t) => t.unread).length);
  protected readonly starredCount = computed(() => this.tickets().filter((t) => t.starred).length);
  protected readonly filtered = computed(() => {
    const needle = this.filter().toLowerCase();
    return this.tickets().filter((t) => t.subject.toLowerCase().includes(needle));
  });
  protected readonly starredList = computed(() => this.tickets().filter((t) => t.starred));
  protected readonly current = computed(() => {
    const v = this.view();
    return v.kind === 'ticket' ? (this.tickets().find((t) => t.id === v.id) ?? null) : null;
  });
  protected readonly nextId = computed<number | null>(() => {
    const v = this.view();
    if (v.kind !== 'ticket') return null;
    const all = this.tickets();
    const i = all.findIndex((t) => t.id === v.id);
    return i >= 0 && i + 1 < all.length ? all[i + 1].id : null;
  });

  constructor() {
    this.loadTickets();
  }

  protected label(t: Ticket): string {
    if (t.unread && t.starred) return `${t.subject} (unread, starred)`;
    if (t.unread) return `${t.subject} (unread)`;
    if (t.starred) return `${t.subject} (starred)`;
    return t.subject;
  }

  protected onFilter(event: Event): void {
    this.filter.set((event.target as HTMLInputElement).value);
  }

  protected showInbox(): void {
    this.leaveTicket();
    this.view.set({ kind: 'inbox' });
  }

  protected showStarred(): void {
    this.leaveTicket();
    this.view.set({ kind: 'starred' });
  }

  protected refresh(): void {
    this.notice.set('');
    this.loadTickets();
  }

  protected loadTickets(): void {
    const seq = ++this.fetchSeq;
    if (this.server() === null) {
      this.loadingTickets.set(true);
      this.ticketsError.set(null);
    }
    fetchTickets().then(
      (answer) => this.onTickets(seq, answer),
      (error: unknown) => this.onTicketsFailed(seq, message(error)),
    );
  }

  private settle(choices: Choices, seq: number, answer: Ticket[] | null): Choices {
    const next: Choices = {};
    for (const key of Object.keys(choices)) {
      const id = Number(key);
      const c = choices[id];
      if (c.pending === 0 && c.minSeq !== null && seq >= c.minSeq) continue;
      next[id] = c;
    }
    void answer;
    return next;
  }

  private onTickets(seq: number, answer: Ticket[]): void {
    if (seq < this.appliedSeq) return;
    this.appliedSeq = seq;
    this.server.set(answer);
    this.ticketsError.set(null);
    this.loadingTickets.set(false);
    this.starChoices.update((c) => this.settle(c, seq, answer));
    this.readChoices.update((c) => this.settle(c, seq, answer));
  }

  private onTicketsFailed(seq: number, text: string): void {
    if (seq < this.appliedSeq) return;
    const base = this.server();
    if (base === null) {
      if (seq === this.fetchSeq) {
        this.loadingTickets.set(false);
        this.ticketsError.set(text);
      }
      return;
    }
    this.notice.set(`could not refresh: ${text}`);
    // saved choices the server accepted become the base, so nothing stays pinned
    const stars = this.starChoices();
    const reads = this.readChoices();
    this.server.set(
      base.map((t) => {
        const s = stars[t.id];
        const r = reads[t.id];
        return {
          ...t,
          starred: s && s.pending === 0 && s.minSeq !== null && seq >= s.minSeq ? s.value : t.starred,
          unread: r && r.pending === 0 && r.minSeq !== null && seq >= r.minSeq ? r.value : t.unread,
        };
      }),
    );
    this.starChoices.update((c) => this.settle(c, seq, null));
    this.readChoices.update((c) => this.settle(c, seq, null));
  }

  private choose(store: WritableSignal<Choices>, id: number, value: boolean): void {
    store.update((all) => {
      const old = all[id];
      return {
        ...all,
        [id]: { value, pending: (old?.pending ?? 0) + 1, minSeq: old?.minSeq ?? null, lastOk: old?.lastOk ?? null },
      };
    });
  }

  private accepted(store: WritableSignal<Choices>, id: number, value: boolean): void {
    const seq = this.fetchSeq + 1;
    store.update((all) => {
      const old = all[id];
      if (!old) return all;
      return { ...all, [id]: { ...old, pending: old.pending - 1, minSeq: seq, lastOk: value } };
    });
    this.loadTickets();
  }

  private declined(store: WritableSignal<Choices>, id: number): void {
    store.update((all) => {
      const old = all[id];
      if (!old) return all;
      const pending = old.pending - 1;
      if (pending > 0) return { ...all, [id]: { ...old, pending } };
      if (old.lastOk !== null) {
        return { ...all, [id]: { ...old, pending, value: old.lastOk } };
      }
      const rest = { ...all };
      delete rest[id];
      return rest;
    });
  }

  protected toggleStar(t: Ticket): void {
    this.notice.set('');
    const value = !t.starred;
    this.choose(this.starChoices, t.id, value);
    setStarred(t.id, value).then(
      () => this.accepted(this.starChoices, t.id, value),
      (error: unknown) => {
        this.declined(this.starChoices, t.id);
        this.notice.set(`could not save star: ${message(error)}`);
      },
    );
  }

  protected open(id: number): void {
    this.leaveTicket();
    this.view.set({ kind: 'ticket', id });
    const t = this.tickets().find((x) => x.id === id);
    if (t?.unread) {
      this.choose(this.readChoices, id, false);
      markRead(id).then(
        () => this.accepted(this.readChoices, id, false),
        (error: unknown) => {
          this.declined(this.readChoices, id);
          this.notice.set(`could not mark read: ${message(error)}`);
        },
      );
    }
    this.replies.set([]);
    const token = this.messagesToken;
    this.closeFeed = watchReplies(id, (reply) => {
      if (token === this.messagesToken) this.replies.update((r) => [...r, reply]);
    });
    this.loadMessages();
  }

  protected openNext(): void {
    const id = this.nextId();
    if (id !== null) this.open(id);
  }

  protected loadMessages(): void {
    const v = this.view();
    if (v.kind !== 'ticket') return;
    const token = this.messagesToken;
    this.loadingMessages.set(true);
    this.messagesError.set(null);
    this.messages.set([]);
    fetchMessages(v.id).then(
      (answer) => {
        if (token !== this.messagesToken) return;
        this.messages.set(answer);
        this.loadingMessages.set(false);
      },
      (error: unknown) => {
        if (token !== this.messagesToken) return;
        this.loadingMessages.set(false);
        this.messagesError.set(message(error));
      },
    );
  }

  private leaveTicket(): void {
    this.messagesToken++;
    if (this.closeFeed) {
      this.closeFeed();
      this.closeFeed = null;
    }
    this.messages.set([]);
    this.replies.set([]);
    this.loadingMessages.set(false);
    this.messagesError.set(null);
  }
}
