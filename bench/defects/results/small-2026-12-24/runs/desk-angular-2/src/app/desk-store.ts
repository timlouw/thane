import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';
import type { Message, Ticket } from '../api.js';

export type View = 'inbox' | 'starred' | 'ticket';
type Field = 'starred' | 'unread';

/**
 * A save the user made: a star or a read mark. It shows at once, until the server's answers have caught up with
 * it. `fetchMark` is the number of the last tickets read issued when the server accepted it: a read issued after
 * that is the one that may drop the save.
 */
interface Save {
  readonly order: number;
  readonly ticketId: number;
  readonly field: Field;
  readonly value: boolean;
  readonly state: 'pending' | 'accepted';
  readonly fetchMark: number;
}

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

@Service()
export class DeskStore {
  readonly view = signal<View>('inbox');
  readonly filter = signal('');
  readonly notice = signal('');
  readonly loaded = signal(false);
  readonly ticketsError = signal<string | null>(null);

  readonly openId = signal<number | null>(null);
  readonly messages = signal<Message[] | null>(null);
  readonly messagesError = signal<string | null>(null);
  readonly replies = signal<Message[]>([]);

  /** the tickets as the server last gave them, in the server's order */
  private readonly base = signal<Ticket[]>([]);
  private readonly saves = signal<Save[]>([]);

  private nextOrder = 0;
  /** tickets read asked for so far */
  private fetchCount = 0;
  /** the tickets read whose answer was applied last */
  private applied = 0;
  /** counts the openings and the leavings of the ticket view: answers of an earlier one are ignored */
  private session = 0;
  private closeFeed: (() => void) | null = null;

  /** the tickets as the page shows them: the saves the user made laid over what the server gave */
  readonly tickets = computed(() => this.base().map((t) => this.shown(t)));
  readonly unreadCount = computed(() => this.tickets().filter((t) => t.unread).length);
  readonly starredCount = computed(() => this.tickets().filter((t) => t.starred).length);
  readonly inboxRows = computed(() => {
    const query = this.filter().toLowerCase();
    return this.tickets().filter((t) => t.subject.toLowerCase().includes(query));
  });
  readonly starredRows = computed(() => this.tickets().filter((t) => t.starred));
  readonly openTicket = computed(() => this.tickets().find((t) => t.id === this.openId()) ?? null);
  readonly nextId = computed(() => {
    const list = this.base();
    const index = list.findIndex((t) => t.id === this.openId());
    return index >= 0 && index + 1 < list.length ? list[index + 1].id : null;
  });
  readonly shownMessages = computed(() => {
    const loaded = this.messages();
    return loaded === null ? [] : [...loaded, ...this.replies()];
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopFeed());
    this.fetch();
  }

  refresh(): void {
    this.notice.set('');
    this.fetch();
  }

  retryTickets(): void {
    this.ticketsError.set(null);
    this.fetch();
  }

  show(view: 'inbox' | 'starred'): void {
    this.stopFeed();
    this.session++;
    this.openId.set(null);
    this.view.set(view);
  }

  open(id: number): void {
    const ticket = this.tickets().find((t) => t.id === id);
    this.stopFeed();
    const session = ++this.session;
    this.openId.set(id);
    this.view.set('ticket');
    this.replies.set([]);
    this.askMessages(id, session);
    this.closeFeed = watchReplies(id, (reply) => {
      if (session === this.session) this.replies.update((all) => [...all, reply]);
    });
    if (ticket?.unread) this.markAsRead(id);
  }

  openNext(): void {
    const next = this.nextId();
    if (next !== null) this.open(next);
  }

  retryMessages(): void {
    const id = this.openId();
    if (id !== null) this.askMessages(id, this.session);
  }

  toggleStar(id: number): void {
    this.notice.set('');
    const ticket = this.tickets().find((t) => t.id === id);
    if (!ticket) return;
    const value = !ticket.starred;
    const save = this.addSave(id, 'starred', value);
    setStarred(id, value).then(
      () => this.accepted(save),
      (e: unknown) => this.declined(save, 'could not save star', reason(e)),
    );
  }

  private fetch(): void {
    const seq = ++this.fetchCount;
    fetchTickets().then(
      (list) => this.applyTickets(seq, list),
      (e: unknown) => this.failTickets(reason(e)),
    );
  }

  private applyTickets(seq: number, list: Ticket[]): void {
    if (seq < this.applied) return;
    this.applied = seq;
    this.base.set(list);
    this.loaded.set(true);
    this.ticketsError.set(null);
    this.prune();
  }

  private failTickets(message: string): void {
    if (this.loaded()) this.notice.set(`could not refresh: ${message}`);
    else this.ticketsError.set(message);
  }

  private markAsRead(id: number): void {
    const save = this.addSave(id, 'unread', false);
    markRead(id).then(
      () => this.accepted(save),
      (e: unknown) => this.declined(save, 'could not mark read', reason(e)),
    );
  }

  private askMessages(id: number, session: number): void {
    this.messages.set(null);
    this.messagesError.set(null);
    fetchMessages(id).then(
      (list) => {
        if (session === this.session) this.messages.set(list);
      },
      (e: unknown) => {
        if (session === this.session) this.messagesError.set(reason(e));
      },
    );
  }

  private shown(t: Ticket): Ticket {
    return { ...t, starred: this.savedValue(t.id, 'starred', t.starred), unread: this.savedValue(t.id, 'unread', t.unread) };
  }

  private savedValue(id: number, field: Field, fromServer: boolean): boolean {
    const mine = this.saves().filter((s) => s.ticketId === id && s.field === field);
    return mine.length > 0 ? mine[mine.length - 1].value : fromServer;
  }

  private addSave(ticketId: number, field: Field, value: boolean): Save {
    const save: Save = { order: ++this.nextOrder, ticketId, field, value, state: 'pending', fetchMark: 0 };
    this.saves.update((all) => [...all, save]);
    return save;
  }

  private accepted(save: Save): void {
    const mark = this.fetchCount;
    this.saves.update((all) =>
      all.map((s) => (s.order === save.order ? { ...s, state: 'accepted' as const, fetchMark: mark } : s)),
    );
    this.fetch();
  }

  private declined(save: Save, label: string, message: string): void {
    this.saves.update((all) => all.filter((s) => s.order !== save.order));
    this.notice.set(`${label}: ${message}`);
    this.prune();
  }

  /**
   * Drops the accepted saves that a read issued after their acceptance has already shown, unless a save of the same
   * mark is still in the air: while one is, the latest choice keeps showing.
   */
  private prune(): void {
    this.saves.update((all) =>
      all.filter(
        (s) =>
          !(
            s.state === 'accepted' &&
            s.fetchMark < this.applied &&
            !all.some((p) => p.state === 'pending' && p.ticketId === s.ticketId && p.field === s.field)
          ),
      ),
    );
  }

  private stopFeed(): void {
    this.closeFeed?.();
    this.closeFeed = null;
  }
}
