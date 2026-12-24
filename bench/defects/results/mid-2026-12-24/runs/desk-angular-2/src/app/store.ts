import { computed, DestroyRef, inject, Service, signal } from '@angular/core';
import type { Message, Ticket } from '../api.js';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';

type Field = 'starred' | 'unread';

/** The saves of one field of one ticket */
interface Saves {
  /** the latest choice of the user, or null when the page shows what the server gave */
  choice: boolean | null;
  /** number of the latest click */
  latest: number;
  /** number of the newest click whose accepted value was taken over */
  accepted: number;
  /** saves not yet answered */
  pending: number;
  /** the choice holds until a read with at least this number arrives */
  needs: number;
}

/** One opening of a ticket: answers that arrive for an earlier one change nothing on the page */
export class Session {
  readonly messages = signal<Message[] | null>(null);
  readonly error = signal<string | null>(null);
  readonly replies = signal<Message[]>([]);
  close: () => void = () => undefined;

  constructor(readonly id: number) {}

  load(): void {
    this.error.set(null);
    fetchMessages(this.id).then(
      (messages) => this.messages.set(messages),
      (error: unknown) => this.error.set(messageOf(error)),
    );
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Service()
export class DeskStore {
  private readonly server = signal<Ticket[] | null>(null);
  private readonly saves = signal<ReadonlyMap<string, Saves>>(new Map());
  private asked = 0;
  private applied = 0;
  private clicks = 0;

  private readonly loadFailure = signal<string | null>(null);
  readonly loadError = this.loadFailure.asReadonly();
  private readonly lastFailure = signal('');
  readonly notice = this.lastFailure.asReadonly();
  private readonly current = signal<Session | null>(null);
  readonly session = this.current.asReadonly();

  /** the tickets as the page shows them; null until the first answer */
  readonly tickets = computed(() => {
    const saves = this.saves();
    return (
      this.server()?.map((ticket) => ({
        ...ticket,
        starred: saves.get(`starred:${ticket.id}`)?.choice ?? ticket.starred,
        unread: saves.get(`unread:${ticket.id}`)?.choice ?? ticket.unread,
      })) ?? null
    );
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.current()?.close());
    this.read(true);
  }

  refresh(): void {
    this.lastFailure.set('');
    this.read(false);
  }

  retry(): void {
    this.loadFailure.set(null);
    this.read(true);
  }

  toggleStar(id: number): void {
    const ticket = this.find(id);
    if (!ticket) return;
    this.lastFailure.set('');
    const starred = !ticket.starred;
    this.save('starred', id, starred, 'could not save star', () =>
      setStarred(id, starred).then((answer) => answer.starred),
    );
  }

  open(id: number): void {
    this.leave();
    const session = new Session(id);
    this.current.set(session);
    session.close = watchReplies(id, (reply) =>
      session.replies.update((replies) => [...replies, reply]),
    );
    session.load();
    if (this.find(id)?.unread) {
      this.save('unread', id, false, 'could not mark read', () =>
        markRead(id).then((answer) => answer.unread),
      );
    }
  }

  leave(): void {
    this.current()?.close();
    this.current.set(null);
  }

  private find(id: number): Ticket | undefined {
    return this.tickets()?.find((ticket) => ticket.id === id);
  }

  private read(first: boolean): void {
    const number = ++this.asked;
    fetchTickets().then(
      (tickets) => {
        // An answer to an older question than the one shown is out of date.
        if (number < this.applied) return;
        this.applied = number;
        this.server.set(tickets);
        this.loadFailure.set(null);
        this.saves.update((saves) => new Map([...saves].map(([key, s]) => [key, this.settle(s)])));
      },
      (error: unknown) => {
        if (!first) this.lastFailure.set(`could not refresh: ${messageOf(error)}`);
        else if (this.server() === null) this.loadFailure.set(messageOf(error));
      },
    );
  }

  /** drops the choice once every save has answered and the tickets read after them are shown */
  private settle(saves: Saves): Saves {
    return saves.pending === 0 && this.applied >= saves.needs ? { ...saves, choice: null } : saves;
  }

  private save(
    field: Field,
    id: number,
    value: boolean,
    failure: string,
    send: () => Promise<boolean>,
  ): void {
    const key = `${field}:${id}`;
    const click = ++this.clicks;
    this.change(key, (s) => ({ ...s, choice: value, latest: click, pending: s.pending + 1 }));
    send().then(
      (accepted) => {
        // Taken over unless the answer to a later click already has been.
        const newest = click > (this.saves().get(key)?.accepted ?? 0);
        if (newest) {
          this.server.update(
            (tickets) =>
              tickets?.map((t) => (t.id === id ? { ...t, [field]: accepted } : t)) ?? null,
          );
        }
        this.read(false);
        this.change(key, (s) => ({
          ...s,
          accepted: newest ? click : s.accepted,
          pending: s.pending - 1,
          needs: this.asked,
        }));
      },
      (error: unknown) => {
        this.lastFailure.set(`${failure}: ${messageOf(error)}`);
        this.change(key, (s) =>
          this.settle({
            ...s,
            choice: click === s.latest ? null : s.choice,
            pending: s.pending - 1,
          }),
        );
      },
    );
  }

  private change(key: string, next: (saves: Saves) => Saves): void {
    this.saves.update((all) => {
      const saves = all.get(key) ?? { choice: null, latest: 0, accepted: 0, pending: 0, needs: 0 };
      return new Map(all).set(key, next(saves));
    });
  }
}
