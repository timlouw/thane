import { computed, Service, signal } from '@angular/core';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';
import type { Message, Ticket } from '../api.js';

export type View = 'inbox' | 'starred' | 'ticket';

type Field = 'starred' | 'unread';

interface Save {
  readonly value: boolean;
  readonly state: 'pending' | 'accepted' | 'declined';
  /** for an accepted save: the number of the read of the tickets asked after it */
  readonly readSeq: number;
}

interface Answer {
  readonly list: readonly Ticket[] | null;
  /** the number of the read that gave the list */
  readonly seq: number;
}

export interface Session {
  readonly id: number;
  readonly messages: readonly Message[] | null;
  readonly error: string | null;
  readonly replies: readonly Message[];
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The state of the desk: what the server last gave, what the user chose since, and the open ticket */
@Service()
export class Desk {
  private readonly answer = signal<Answer>({ list: null, seq: 0 });
  private readonly saves = signal<ReadonlyMap<string, readonly Save[]>>(new Map());
  private reads = 0;
  private closeFeed: (() => void) | null = null;

  readonly view = signal<View>('inbox');
  readonly filter = signal('');
  readonly notice = signal('');
  readonly loadError = signal<string | null>(null);
  readonly session = signal<Session | null>(null);

  /** the tickets as the page shows them, or null before the first answer */
  readonly tickets = computed<readonly Ticket[] | null>(() => {
    const { list, seq } = this.answer();
    const saves = this.saves();
    const shown = (ticket: Ticket, field: Field): boolean => {
      const made = saves.get(`${field}:${ticket.id}`);
      const latest = made?.at(-1);
      if (!made || !latest) return ticket[field];
      if (latest.state !== 'declined') return latest.value;
      const accepted = made.filter((save) => save.state === 'accepted' && save.readSeq > seq).at(-1);
      return accepted ? accepted.value : ticket[field];
    };
    return (
      list?.map((ticket) => ({
        ...ticket,
        starred: shown(ticket, 'starred'),
        unread: shown(ticket, 'unread'),
      })) ?? null
    );
  });

  constructor() {
    this.read(true);
  }

  show(view: 'inbox' | 'starred'): void {
    this.leaveTicket();
    this.view.set(view);
  }

  refresh(): void {
    this.notice.set('');
    this.read(false);
  }

  retryTickets(): void {
    this.loadError.set(null);
    this.read(true);
  }

  open(id: number): void {
    this.leaveTicket();
    this.session.set({ id, messages: null, error: null, replies: [] });
    this.view.set('ticket');
    this.closeFeed = watchReplies(id, (reply) => {
      this.session.update((session) =>
        session?.id === id ? { ...session, replies: [...session.replies, reply] } : session,
      );
    });
    this.loadMessages();
    if (this.tickets()?.find((ticket) => ticket.id === id)?.unread) {
      this.save(id, 'unread', false, () => markRead(id), 'could not mark read');
    }
  }

  retryMessages(): void {
    this.session.update((session) => session && { ...session, error: null });
    this.loadMessages();
  }

  toggleStar(ticket: Ticket): void {
    this.notice.set('');
    const starred = !ticket.starred;
    this.save(ticket.id, 'starred', starred, () => setStarred(ticket.id, starred), 'could not save star');
  }

  private leaveTicket(): void {
    this.closeFeed?.();
    this.closeFeed = null;
    this.session.set(null);
  }

  private loadMessages(): void {
    const id = this.session()?.id;
    if (id === undefined) return;
    // An answer counts only for the visit to the ticket that asked for it.
    const visit = this.closeFeed;
    const settle = (change: Partial<Session>) => {
      if (this.closeFeed !== visit) return;
      this.session.update((session) => session && { ...session, ...change });
    };
    fetchMessages(id).then(
      (messages) => settle({ messages }),
      (error: unknown) => settle({ error: messageOf(error) }),
    );
  }

  /** asks for the tickets and returns the number of this read */
  private read(first: boolean): number {
    const seq = ++this.reads;
    fetchTickets().then(
      (list) => {
        if (seq <= this.answer().seq) return;
        this.answer.set({ list, seq });
        this.loadError.set(null);
        this.prune();
      },
      (error: unknown) => {
        if (!first) this.notice.set(`could not refresh: ${messageOf(error)}`);
        else if (this.answer().list === null) this.loadError.set(messageOf(error));
      },
    );
    return seq;
  }

  private save(
    id: number,
    field: Field,
    value: boolean,
    send: () => Promise<unknown>,
    failure: string,
  ): void {
    const key = `${field}:${id}`;
    const save: Save = { value, state: 'pending', readSeq: 0 };
    this.saves.update((saves) => new Map(saves).set(key, [...(saves.get(key) ?? []), save]));

    let current = save;
    const settle = (state: 'accepted' | 'declined', readSeq: number) => {
      const next: Save = { value, state, readSeq };
      this.saves.update((saves) =>
        new Map(saves).set(
          key,
          (saves.get(key) ?? []).map((made) => (made === current ? next : made)),
        ),
      );
      current = next;
      this.prune();
    };
    send().then(
      () => settle('accepted', this.read(false)),
      (error: unknown) => {
        this.notice.set(`${failure}: ${messageOf(error)}`);
        settle('declined', 0);
      },
    );
  }

  /** forgets the choices that nothing is waiting for any more */
  private prune(): void {
    const { seq } = this.answer();
    this.saves.update(
      (saves) =>
        new Map(
          [...saves].filter(([, made]) =>
            made.some(
              (save) => save.state === 'pending' || (save.state === 'accepted' && save.readSeq > seq),
            ),
          ),
        ),
    );
  }
}
