import { Service, computed, signal, type OnDestroy } from '@angular/core';
import {
  fetchMessages,
  fetchTickets,
  markRead,
  setStarred,
  watchReplies,
  type Message,
  type Ticket,
} from '../api.js';

type Field = 'starred' | 'unread';
const FIELDS: readonly Field[] = ['starred', 'unread'];

/**
 * One field of one ticket that the user changed. `value` is the latest choice and is shown while it is set.
 * `accepted` is what the server last took for the field; it is shown until a read of the tickets that was
 * asked after that acceptance has arrived.
 */
interface Choice {
  value: boolean;
  inFlight: number;
  accepted: boolean | null;
  acceptedAt: number | null;
}
type Choices = Partial<Record<Field, Choice>>;

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

@Service()
export class Desk implements OnDestroy {
  /** orders requests and answers: every read and every accepted save takes the next number */
  private clock = 0;
  /** number of the read whose answer is shown */
  private shownSeq = 0;
  /** changes at every open and leave, so answers for a ticket that is no longer open are ignored */
  private openSeq = 0;
  private stopReplies: (() => void) | null = null;
  private readonly choices = signal<ReadonlyMap<number, Choices>>(new Map());

  readonly list = signal<readonly Ticket[] | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly notice = signal('');
  readonly view = signal<'inbox' | 'starred' | 'ticket'>('inbox');
  readonly openId = signal<number | null>(null);
  readonly messages = signal<readonly Message[] | null>(null);
  readonly messagesError = signal<string | null>(null);
  readonly replies = signal<readonly Message[]>([]);

  readonly tickets = computed(() => (this.list() ?? []).map((ticket) => this.show(ticket)));
  readonly starredTickets = computed(() => this.tickets().filter((ticket) => ticket.starred));
  readonly unreadCount = computed(() => this.tickets().filter((ticket) => ticket.unread).length);
  readonly starredCount = computed(() => this.starredTickets().length);
  readonly current = computed(() => {
    const id = this.openId();
    return this.tickets().find((ticket) => ticket.id === id) ?? null;
  });
  readonly next = computed(() => {
    const id = this.openId();
    const list = this.list() ?? [];
    const at = list.findIndex((ticket) => ticket.id === id);
    return at >= 0 && at + 1 < list.length ? list[at + 1].id : null;
  });
  readonly thread = computed<readonly Message[]>(() => {
    const loaded = this.messages();
    return loaded === null ? [] : [...loaded, ...this.replies()];
  });

  ngOnDestroy(): void {
    this.leave();
  }

  /** asks for the tickets; used on load, by retry, and after an accepted save */
  load(): void {
    const seq = ++this.clock;
    if (this.list() === null) this.loadError.set(null);
    fetchTickets().then(
      (list) => this.applyList(seq, list),
      (error: unknown) => this.failList(message(error)),
    );
  }

  /** the refresh button: clears the notice and asks again */
  refresh(): void {
    this.notice.set('');
    this.load();
  }

  showInbox(): void {
    this.leave();
    this.view.set('inbox');
  }

  showStarred(): void {
    this.leave();
    this.view.set('starred');
  }

  open(id: number): void {
    this.leave();
    const token = this.openSeq;
    this.openId.set(id);
    this.view.set('ticket');
    if (this.tickets().find((ticket) => ticket.id === id)?.unread) this.markAsRead(id);
    this.stopReplies = watchReplies(id, (reply) => {
      if (token === this.openSeq) this.replies.update((all) => [...all, reply]);
    });
    this.loadMessages(id, token);
  }

  openNext(): void {
    const id = this.next();
    if (id !== null) this.open(id);
  }

  retryMessages(): void {
    const id = this.openId();
    if (id !== null) this.loadMessages(id, this.openSeq);
  }

  retryTickets(): void {
    this.load();
  }

  toggleStar(id: number): void {
    const ticket = this.tickets().find((t) => t.id === id);
    if (!ticket) return;
    this.notice.set('');
    const starred = !ticket.starred;
    this.save(id, 'starred', starred, () => setStarred(id, starred), 'could not save star');
  }

  private markAsRead(id: number): void {
    this.save(id, 'unread', false, () => markRead(id), 'could not mark read');
  }

  private show(ticket: Ticket): Ticket {
    const entry = this.choices().get(ticket.id);
    if (!entry) return ticket;
    return {
      ...ticket,
      starred: entry.starred?.value ?? ticket.starred,
      unread: entry.unread?.value ?? ticket.unread,
    };
  }

  private save(id: number, field: Field, value: boolean, send: () => Promise<unknown>, label: string): void {
    this.edit(id, field, (choice) => ({
      value,
      inFlight: (choice?.inFlight ?? 0) + 1,
      accepted: choice?.accepted ?? null,
      acceptedAt: choice?.acceptedAt ?? null,
    }));
    send().then(
      () => this.accepted(id, field, value),
      (error: unknown) => this.declined(id, field, `${label}: ${message(error)}`),
    );
  }

  private accepted(id: number, field: Field, value: boolean): void {
    const at = ++this.clock;
    this.edit(id, field, (choice) =>
      choice ? { ...choice, inFlight: choice.inFlight - 1, accepted: value, acceptedAt: at } : null,
    );
    this.load();
  }

  private declined(id: number, field: Field, text: string): void {
    this.notice.set(text);
    this.edit(id, field, (choice) => {
      if (!choice) return null;
      if (choice.inFlight > 1) return { ...choice, inFlight: choice.inFlight - 1 };
      if (choice.accepted === null) return null;
      return { value: choice.accepted, inFlight: 0, accepted: choice.accepted, acceptedAt: choice.acceptedAt };
    });
  }

  private applyList(seq: number, list: Ticket[]): void {
    if (seq < this.shownSeq) return;
    this.shownSeq = seq;
    this.list.set(list);
    this.loadError.set(null);
    this.choices.update((all) => {
      const next = new Map<number, Choices>();
      for (const [id, entry] of all) {
        const kept: Choices = {};
        for (const field of FIELDS) {
          const choice = entry[field];
          if (!choice) continue;
          if (choice.acceptedAt === null || choice.acceptedAt > seq) {
            kept[field] = choice;
          } else if (choice.inFlight > 0) {
            kept[field] = { ...choice, accepted: null, acceptedAt: null };
          }
        }
        if (Object.keys(kept).length > 0) next.set(id, kept);
      }
      return next;
    });
  }

  private failList(text: string): void {
    if (this.list() === null) this.loadError.set(text);
    else this.notice.set(`could not refresh: ${text}`);
  }

  private loadMessages(id: number, token: number): void {
    this.messages.set(null);
    this.messagesError.set(null);
    fetchMessages(id).then(
      (list) => {
        if (token === this.openSeq) this.messages.set(list);
      },
      (error: unknown) => {
        if (token === this.openSeq) this.messagesError.set(message(error));
      },
    );
  }

  private leave(): void {
    this.stopReplies?.();
    this.stopReplies = null;
    this.openSeq++;
    this.openId.set(null);
    this.messages.set(null);
    this.messagesError.set(null);
    this.replies.set([]);
  }

  private edit(id: number, field: Field, change: (choice: Choice | undefined) => Choice | null): void {
    this.choices.update((all) => {
      const next = new Map(all);
      const entry: Choices = { ...next.get(id) };
      const choice = change(entry[field]);
      if (choice) entry[field] = choice;
      else delete entry[field];
      if (entry.starred || entry.unread) next.set(id, entry);
      else next.delete(id);
      return next;
    });
  }
}
