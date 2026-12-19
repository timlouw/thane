// The desk's tickets, as a service every view reads. What the server last said (`server`) is kept apart from what
// the user chose: a star or a read mark the user set shows over the server's until every save of it has answered and
// the tickets read after the last of them have arrived, so no answer in between can replace it. Each read is
// numbered, and an answer older than the one shown is dropped.
import { Service, computed, signal } from '@angular/core';
import { type Ticket, fetchTickets, markRead, setStarred } from '../api.js';

type Mark = 'starred' | 'unread';

interface Chosen {
  value: boolean;
  /** saves of this mark that have not answered */
  inAir: number;
  /** the value of the last save the server accepted, when there is one */
  accepted: boolean | null;
  /** the read that must arrive before the server's value shows again */
  awaits: number | null;
}

type Choices = Readonly<Record<Mark, ReadonlyMap<number, Chosen>>>;

const FAILED: Record<Mark, string> = { starred: 'could not save star', unread: 'could not mark read' };

@Service()
export class Desk {
  readonly first = signal<'loading' | 'failed' | 'done'>('loading');
  readonly firstMessage = signal('');
  /** the message of the last failure, until the next star or refresh */
  readonly notice = signal('');
  private readonly server = signal<Ticket[]>([]);
  private readonly chosen = signal<Choices>({ starred: new Map(), unread: new Map() });
  private reads = 0;
  private shownRead = 0;

  /** The tickets as the page shows them: the server's, with the user's choices over them */
  readonly tickets = computed(() => {
    const chosen = this.chosen();
    return this.server().map((ticket) => ({
      ...ticket,
      starred: chosen.starred.get(ticket.id)?.value ?? ticket.starred,
      unread: chosen.unread.get(ticket.id)?.value ?? ticket.unread,
    }));
  });

  constructor() {
    this.read(true);
  }

  retry(): void {
    this.first.set('loading');
    this.read(true);
  }

  refresh(): void {
    this.notice.set('');
    this.read(false);
  }

  star(ticket: Ticket): void {
    this.notice.set('');
    const starred = !ticket.starred;
    this.save('starred', ticket.id, starred, () => setStarred(ticket.id, starred));
  }

  /** Opening a ticket that shows as unread marks it read */
  opened(ticket: Ticket): void {
    if (ticket.unread) this.save('unread', ticket.id, false, () => markRead(ticket.id));
  }

  private save(mark: Mark, id: number, value: boolean, call: () => Promise<unknown>): void {
    const before = this.chosen()[mark].get(id);
    this.setChosen(mark, id, {
      value,
      inAir: (before?.inAir ?? 0) + 1,
      accepted: before?.accepted ?? null,
      awaits: before?.awaits ?? null,
    });
    call().then(
      () => {
        const read = this.read(false);
        const now = this.chosen()[mark].get(id);
        if (now === undefined) return;
        this.setChosen(mark, id, { ...now, inAir: now.inAir - 1, accepted: value, awaits: read });
      },
      (thrown: Error) => {
        this.notice.set(`${FAILED[mark]}: ${thrown.message}`);
        const now = this.chosen()[mark].get(id);
        if (now === undefined) return;
        if (now.inAir > 1) this.setChosen(mark, id, { ...now, inAir: now.inAir - 1 });
        else if (now.accepted !== null) this.setChosen(mark, id, { ...now, inAir: 0, value: now.accepted });
        else this.setChosen(mark, id, undefined);
      },
    );
  }

  /** Asks for the tickets, and returns the number of the read */
  private read(first: boolean): number {
    const mine = ++this.reads;
    fetchTickets().then(
      (tickets) => {
        if (mine <= this.shownRead) return;
        this.shownRead = mine;
        // a choice is settled when its saves have answered and the read after the last of them arrived
        const standing = (marks: ReadonlyMap<number, Chosen>): ReadonlyMap<number, Chosen> =>
          new Map(
            [...marks].filter(([, chosen]) => !(chosen.inAir === 0 && chosen.awaits !== null && chosen.awaits <= mine)),
          );
        const chosen = this.chosen();
        this.chosen.set({ starred: standing(chosen.starred), unread: standing(chosen.unread) });
        this.server.set(tickets);
        this.first.set('done');
      },
      (thrown: Error) => {
        if (first) {
          this.first.set('failed');
          this.firstMessage.set(thrown.message);
        } else this.notice.set(`could not refresh: ${thrown.message}`);
      },
    );
    return mine;
  }

  private setChosen(mark: Mark, id: number, chosen: Chosen | undefined): void {
    this.chosen.update((all) => {
      const marks = new Map(all[mark]);
      if (chosen === undefined) marks.delete(id);
      else marks.set(id, chosen);
      return { ...all, [mark]: marks };
    });
  }
}
