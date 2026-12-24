import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import type { Message, Ticket } from '../api.js';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';
import { Mark, Save, accept, begin, decline, settle } from './saves';

/** One opening of a ticket: its messages and the replies that arrived while it was open. */
export interface Opening {
  readonly number: number;
  readonly id: number;
  readonly subject: string;
  readonly messages: readonly Message[] | null;
  readonly error: string | null;
  readonly replies: readonly Message[];
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

@Service()
export class Desk {
  private readonly server = signal<readonly Ticket[] | null>(null);
  private readonly saves = signal<ReadonlyMap<string, Save>>(new Map());
  private reads = 0;
  private shownRead = 0;
  private saveCount = 0;
  private openCount = 0;
  private closeFeed: (() => void) | null = null;

  private readonly _loadError = signal<string | null>(null);
  readonly loadError = this._loadError.asReadonly();
  private readonly _notice = signal('');
  readonly notice = this._notice.asReadonly();
  private readonly _opening = signal<Opening | null>(null);
  readonly opening = this._opening.asReadonly();

  /** the tickets as the page shows them */
  readonly tickets = computed(() => {
    const saves = this.saves();
    const mark = (ticket: Ticket, name: Mark) => {
      const save = saves.get(`${ticket.id}:${name}`);
      return save?.choice ?? save?.accepted?.value ?? ticket[name];
    };
    return (
      this.server()?.map((ticket) => ({
        ...ticket,
        starred: mark(ticket, 'starred'),
        unread: mark(ticket, 'unread'),
      })) ?? null
    );
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.close());
    void this.read();
  }

  refresh(): void {
    this._notice.set('');
    void this.read();
  }

  retryTickets(): void {
    this._loadError.set(null);
    void this.read();
  }

  toggleStar(id: number): void {
    const ticket = this.find(id);
    if (!ticket) return;
    this._notice.set('');
    const value = !ticket.starred;
    void this.save(id, 'starred', value, 'could not save star', async () => {
      return (await setStarred(id, value)).starred;
    });
  }

  open(id: number): void {
    const ticket = this.find(id);
    if (!ticket) return;
    this.close();
    const number = ++this.openCount;
    this._opening.set({
      number,
      id,
      subject: ticket.subject,
      messages: null,
      error: null,
      replies: [],
    });
    this.closeFeed = watchReplies(id, (reply) =>
      this.updateOpening(number, (opening) => ({ replies: [...opening.replies, reply] })),
    );
    void this.readMessages(number, id);
    if (ticket.unread) {
      void this.save(id, 'unread', false, 'could not mark read', async () => {
        return (await markRead(id)).unread;
      });
    }
  }

  close(): void {
    this.closeFeed?.();
    this.closeFeed = null;
    this._opening.set(null);
  }

  retryMessages(): void {
    const opening = this._opening();
    if (!opening) return;
    this.updateOpening(opening.number, () => ({ error: null }));
    void this.readMessages(opening.number, opening.id);
  }

  private find(id: number): Ticket | undefined {
    return this.tickets()?.find((ticket) => ticket.id === id);
  }

  /** Changes the open ticket, unless another opening has taken its place. */
  private updateOpening(number: number, change: (opening: Opening) => Partial<Opening>): void {
    this._opening.update((opening) =>
      opening?.number === number ? { ...opening, ...change(opening) } : opening,
    );
  }

  private async readMessages(number: number, id: number): Promise<void> {
    try {
      const messages = await fetchMessages(id);
      this.updateOpening(number, () => ({ messages, error: null }));
    } catch (error) {
      this.updateOpening(number, () => ({ error: messageOf(error) }));
    }
  }

  private async read(): Promise<void> {
    const read = ++this.reads;
    try {
      const tickets = await fetchTickets();
      // An answer to an older question than the one on the page is out of date.
      if (read < this.shownRead) return;
      this.shownRead = read;
      this.server.set(tickets);
      this._loadError.set(null);
      this.saves.update((saves) => {
        const next = new Map<string, Save>();
        for (const [key, entry] of saves) {
          const left = settle(entry, read);
          if (left) next.set(key, left);
        }
        return next;
      });
    } catch (error) {
      const message = messageOf(error);
      if (read > 1) this._notice.set(`could not refresh: ${message}`);
      if (this.server() === null && read === this.reads) this._loadError.set(message);
    }
  }

  private async save(
    id: number,
    mark: Mark,
    value: boolean,
    failure: string,
    send: () => Promise<boolean>,
  ): Promise<void> {
    const key = `${id}:${mark}`;
    const save = ++this.saveCount;
    this.change(key, (entry) => begin(entry, save, value));
    try {
      const accepted = await send();
      const need = this.reads + 1;
      this.change(key, (entry) => entry && accept(entry, save, accepted, need));
      void this.read();
    } catch (error) {
      this._notice.set(`${failure}: ${messageOf(error)}`);
      this.change(key, (entry) => entry && settle(decline(entry, save), this.shownRead));
    }
  }

  private change(key: string, update: (entry: Save | undefined) => Save | undefined): void {
    this.saves.update((saves) => {
      const next = new Map(saves);
      const entry = update(next.get(key));
      if (entry) next.set(key, entry);
      else next.delete(key);
      return next;
    });
  }
}
