import { fetchMessages, fetchTickets, markRead, setStarred, type Message, type Ticket } from './api.js';

type Field = 'starred' | 'unread';

/** One change the user made that the tickets read from the server may not show yet */
type Change = {
  order: number;
  value: boolean;
  status: 'saving' | 'accepted' | 'declined';
  /** the number of the last read asked before the save was accepted */
  readBefore: number;
};

/** The ticket the view shows, from its opening until it is left */
export type Session = {
  key: number;
  id: number;
  subject: string;
  messages: Message[] | null;
  error: string | null;
  replies: Message[];
};

export type State = {
  view: 'inbox' | 'starred' | 'ticket';
  filter: string;
  notice: string;
  /** the last answer of fetchTickets */
  server: Ticket[] | null;
  loadError: string | null;
  changes: ReadonlyMap<string, readonly Change[]>;
  session: Session | null;
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The value the changes of one field give it, or undefined when the server's value holds */
function chosen(changes: readonly Change[]): boolean | undefined {
  const latest = changes.at(-1);
  if (latest && latest.status !== 'declined') return latest.value;
  return [...changes].reverse().find((change) => change.status === 'accepted')?.value;
}

export function shownTickets({ server, changes }: State): Ticket[] {
  return (server ?? []).map((ticket) => ({
    ...ticket,
    starred: chosen(changes.get(`${ticket.id}:starred`) ?? []) ?? ticket.starred,
    unread: chosen(changes.get(`${ticket.id}:unread`) ?? []) ?? ticket.unread,
  }));
}

/** Drops the changes of one field that have nothing left to say */
function prune(changes: readonly Change[], read: number): readonly Change[] {
  const saving = changes.some((change) => change.status === 'saving');
  const covered = (change: Change) => change.status === 'accepted' && change.readBefore < read;
  if (changes.at(-1)?.status === 'declined') {
    const left = changes.filter((change) => !covered(change));
    return left.some((change) => change.status !== 'declined') ? left : [];
  }
  const settled = !saving && changes.every((change) => change.status === 'declined' || covered(change));
  return settled ? [] : changes;
}

export function createStore() {
  let state: State = {
    view: 'inbox',
    filter: '',
    notice: '',
    server: null,
    loadError: null,
    changes: new Map(),
    session: null,
  };
  const listeners = new Set<() => void>();
  let started = false;
  let reads = 0;
  let applied = 0;
  let orders = 0;
  let sessions = 0;

  function set(patch: Partial<State>) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  }

  function setSession(key: number, patch: (session: Session) => Partial<Session>) {
    const { session } = state;
    if (session?.key === key) set({ session: { ...session, ...patch(session) } });
  }

  async function read(first: boolean) {
    const number = ++reads;
    try {
      const tickets = await fetchTickets();
      // an answer to an older question than the one already shown is out of date
      if (number < applied) return;
      applied = number;
      const changes = new Map<string, readonly Change[]>();
      state.changes.forEach((list, key) => {
        const left = prune(list, number);
        if (left.length > 0) changes.set(key, left);
      });
      set({ server: tickets, loadError: null, changes });
    } catch (error) {
      if (!first) set({ notice: `could not refresh: ${messageOf(error)}` });
      else if (state.server === null) set({ loadError: messageOf(error) });
    }
  }

  async function save(id: number, field: Field, value: boolean) {
    const key = `${id}:${field}`;
    const order = ++orders;
    const update = (change: (list: readonly Change[]) => readonly Change[]) => {
      const changes = new Map(state.changes);
      const left = prune(change(changes.get(key) ?? []), applied);
      if (left.length > 0) changes.set(key, left);
      else changes.delete(key);
      return changes;
    };
    const settle = (status: 'accepted' | 'declined') =>
      update((list) =>
        list.map((change) => (change.order === order ? { ...change, status, readBefore: reads } : change)),
      );

    set({ changes: update((list) => [...list, { order, value, status: 'saving', readBefore: 0 }]) });
    try {
      await (field === 'starred' ? setStarred(id, value) : markRead(id));
    } catch (error) {
      const what = field === 'starred' ? 'save star' : 'mark read';
      set({ changes: settle('declined'), notice: `could not ${what}: ${messageOf(error)}` });
      return;
    }
    set({ changes: settle('accepted') });
    void read(false);
  }

  async function loadMessages(key: number, id: number) {
    try {
      const messages = await fetchMessages(id);
      setSession(key, () => ({ messages }));
    } catch (error) {
      setSession(key, () => ({ error: messageOf(error) }));
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,
    start() {
      if (started) return;
      started = true;
      void read(true);
    },
    retryTickets() {
      set({ loadError: null });
      void read(true);
    },
    refresh() {
      set({ notice: '' });
      void read(false);
    },
    show(view: 'inbox' | 'starred') {
      set({ view, session: null });
    },
    setFilter(filter: string) {
      set({ filter });
    },
    open(id: number) {
      const ticket = shownTickets(state).find((each) => each.id === id);
      if (!ticket) return;
      const key = ++sessions;
      set({
        view: 'ticket',
        session: { key, id, subject: ticket.subject, messages: null, error: null, replies: [] },
      });
      void loadMessages(key, id);
      if (ticket.unread) void save(id, 'unread', false);
    },
    retryMessages() {
      const { session } = state;
      if (!session) return;
      setSession(session.key, () => ({ error: null }));
      void loadMessages(session.key, session.id);
    },
    addReply(key: number, reply: Message) {
      setSession(key, (session) => ({ replies: [...session.replies, reply] }));
    },
    toggleStar(id: number) {
      const ticket = shownTickets(state).find((each) => each.id === id);
      if (!ticket) return;
      set({ notice: '' });
      void save(id, 'starred', !ticket.starred);
    },
  };
}

export type Store = ReturnType<typeof createStore>;
