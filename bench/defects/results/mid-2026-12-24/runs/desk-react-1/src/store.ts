import { fetchMessages, fetchTickets, markRead, setStarred, type Message, type Ticket } from './api.js';

export type View = 'inbox' | 'starred' | 'ticket';

/** One opening of a ticket: a new one each time, so nothing of an earlier opening can show in it */
export type Session = {
  key: number;
  id: number;
  messages: Message[] | null;
  error: string | null;
  replies: Message[];
};

export type Snapshot = {
  /** the tickets as the page shows them; null until the first answer */
  tickets: Ticket[] | null;
  loadError: string | null;
  notice: string;
  view: View;
  session: Session | null;
};

type Field = 'starred' | 'unread';

/** What is known of one mark of one ticket beyond the last read of the tickets */
type Mark = {
  /** saves that have not answered */
  pending: number;
  /** the user's latest choice; null once it is declined or confirmed by a read */
  choice: { value: boolean; save: number } | null;
  /** the last value a save was accepted with, until the read asked after it (number `read`) arrives */
  accepted: { value: boolean; read: number } | null;
  /** the number of the read asked after the last accepted save */
  settledBy: number;
};

export function createStore() {
  let server: Ticket[] | null = null;
  let loadError: string | null = null;
  let notice = '';
  let view: View = 'inbox';
  let session: Session | null = null;

  let reads = 0;
  let readsInAir = 0;
  let applied = 0;
  let saves = 0;
  let sessions = 0;
  const marks = new Map<string, Mark>();
  const listeners = new Set<() => void>();

  function markOf(id: number, field: Field): Mark {
    const key = `${field}:${id}`;
    let mark = marks.get(key);
    if (!mark) {
      mark = { pending: 0, choice: null, accepted: null, settledBy: 0 };
      marks.set(key, mark);
    }
    return mark;
  }

  function shown(ticket: Ticket, field: Field): boolean {
    const mark = marks.get(`${field}:${ticket.id}`);
    return mark?.choice?.value ?? mark?.accepted?.value ?? ticket[field];
  }

  function build(): Snapshot {
    return {
      tickets:
        server?.map((t) => ({ ...t, starred: shown(t, 'starred'), unread: shown(t, 'unread') })) ?? null,
      loadError,
      notice,
      view,
      session,
    };
  }

  let snapshot = build();

  /** drops what the reads that have arrived make obsolete */
  function settle() {
    for (const mark of marks.values()) {
      if (mark.accepted && applied >= mark.accepted.read) mark.accepted = null;
      if (mark.pending === 0 && mark.settledBy > 0 && applied >= mark.settledBy) mark.choice = null;
    }
  }

  function emit() {
    settle();
    snapshot = build();
    listeners.forEach((listener) => listener());
  }

  function read() {
    const number = ++reads;
    readsInAir++;
    loadError = null;
    fetchTickets().then(
      (tickets) => {
        readsInAir--;
        // An answer to an earlier question than the one shown is out of date
        if (number > applied) {
          applied = number;
          server = tickets;
          loadError = null;
        }
        emit();
      },
      (error: Error) => {
        readsInAir--;
        if (number > 1) notice = `could not refresh: ${error.message}`;
        if (server === null && readsInAir === 0) loadError = error.message;
        emit();
      },
    );
  }

  function save(id: number, field: Field, value: boolean) {
    const mark = markOf(id, field);
    const number = ++saves;
    mark.pending++;
    mark.choice = { value, save: number };
    // The choice is new: no read asked so far can confirm it
    mark.settledBy = 0;

    const request =
      field === 'starred'
        ? setStarred(id, value).then((answer) => answer.starred)
        : markRead(id).then((answer) => answer.unread);
    request.then(
      (saved) => {
        mark.pending--;
        mark.accepted = { value: saved, read: reads + 1 };
        mark.settledBy = reads + 1;
        read();
        emit();
      },
      (error: Error) => {
        mark.pending--;
        if (mark.choice?.save === number) mark.choice = null;
        notice = `could not ${field === 'starred' ? 'save star' : 'mark read'}: ${error.message}`;
        emit();
      },
    );
  }

  function load(current: Session) {
    const { key, id } = current;
    const update = (change: Partial<Session>) => {
      if (session?.key !== key) return;
      session = { ...session, ...change };
      emit();
    };
    fetchMessages(id).then(
      (messages) => update({ messages }),
      (error: Error) => update({ error: error.message }),
    );
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,

    /** the first read, asked once however often this is called */
    start() {
      if (reads === 0) {
        read();
        emit();
      }
    },
    retryTickets() {
      read();
      emit();
    },
    refresh() {
      notice = '';
      read();
      emit();
    },
    show(next: 'inbox' | 'starred') {
      view = next;
      session = null;
      emit();
    },
    open(id: number) {
      const ticket = server?.find((t) => t.id === id);
      if (!ticket) return;
      view = 'ticket';
      session = { key: ++sessions, id, messages: null, error: null, replies: [] };
      load(session);
      if (shown(ticket, 'unread')) save(id, 'unread', false);
      emit();
    },
    retryMessages() {
      if (!session) return;
      session = { ...session, error: null };
      load(session);
      emit();
    },
    reply(key: number, reply: Message) {
      if (session?.key !== key) return;
      session = { ...session, replies: [...session.replies, reply] };
      emit();
    },
    toggleStar(id: number) {
      const ticket = server?.find((t) => t.id === id);
      if (!ticket) return;
      notice = '';
      save(id, 'starred', !shown(ticket, 'starred'));
      emit();
    },
  };
}

export type Store = ReturnType<typeof createStore>;
