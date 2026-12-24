import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from './api.js';
import type { Message, Ticket } from './api.js';

type Field = 'starred' | 'unread';

/** A change the user made that the tickets read from the server do not yet have to show */
type Save = {
  key: number;
  id: number;
  field: Field;
  value: boolean;
  /** when the server accepted it, on the clock the reads are numbered by; null while unanswered */
  acceptedAt: number | null;
  /** a later choice was declined: not shown again unless the server accepts it */
  muted: boolean;
};

export type Thread = {
  id: number;
  messages: Message[] | null;
  error: string | null;
  replies: Message[];
};

export type State = {
  view: 'inbox' | 'starred' | 'ticket';
  server: Ticket[] | null;
  loadError: string | null;
  notice: string;
  saves: Save[];
  thread: Thread | null;
};

/** The tickets as the page shows them: the server's, with the user's saves over them */
export function shownTickets(state: State): Ticket[] | null {
  if (!state.server) return null;
  return state.server.map((ticket) => {
    const shown = { ...ticket };
    for (const save of state.saves) {
      if (save.id === ticket.id && !save.muted) shown[save.field] = save.value;
    }
    return shown;
  });
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createStore() {
  let state: State = {
    view: 'inbox',
    server: null,
    loadError: null,
    notice: '',
    saves: [],
    thread: null,
  };
  const listeners = new Set<() => void>();
  let clock = 0;
  let applied = 0;
  let started = false;
  let saveKey = 0;
  // Identifies the opening of a ticket, so that nothing from an earlier one shows
  let opening = 0;
  let closeFeed: (() => void) | null = null;

  const set = (patch: Partial<State>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };

  /** Drops the saves of a field once all are answered and tickets read after them are here */
  const settle = (saves: Save[]) =>
    saves.filter((save) =>
      saves.some(
        (other) =>
          other.id === save.id &&
          other.field === save.field &&
          (other.acceptedAt === null || other.acceptedAt >= applied),
      ),
    );

  async function read(first: boolean) {
    const seq = ++clock;
    try {
      const tickets = await fetchTickets();
      if (seq < applied) return;
      applied = seq;
      set({ server: tickets, loadError: null, saves: settle(state.saves) });
    } catch (error) {
      if (!first) set({ notice: `could not refresh: ${messageOf(error)}` });
      else if (!state.server) set({ loadError: messageOf(error) });
    }
  }

  async function save(id: number, field: Field, value: boolean) {
    const key = ++saveKey;
    set({ saves: [...state.saves, { key, id, field, value, acceptedAt: null, muted: false }] });
    try {
      await (field === 'starred' ? setStarred(id, value) : markRead(id));
    } catch (error) {
      const sameField = (other: Save) => other.id === id && other.field === field;
      const latest = state.saves.filter((other) => sameField(other) && !other.muted).at(-1);
      let saves = state.saves.filter((other) => other.key !== key);
      if (latest?.key === key) {
        saves = saves.map((other) =>
          sameField(other) && other.acceptedAt === null ? { ...other, muted: true } : other,
        );
      }
      const what = field === 'starred' ? 'save star' : 'mark read';
      set({ saves: settle(saves), notice: `could not ${what}: ${messageOf(error)}` });
      return;
    }
    set({
      saves: state.saves.map((other) =>
        other.key === key ? { ...other, acceptedAt: clock, muted: false } : other,
      ),
    });
    void read(false);
  }

  async function loadMessages(token: number, id: number) {
    const update = (patch: Partial<Thread>) => {
      if (token === opening && state.thread) set({ thread: { ...state.thread, ...patch } });
    };
    try {
      update({ messages: await fetchMessages(id) });
    } catch (error) {
      update({ error: messageOf(error) });
    }
  }

  function leaveThread() {
    opening += 1;
    closeFeed?.();
    closeFeed = null;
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
    showTab(view: 'inbox' | 'starred') {
      leaveThread();
      set({ view, thread: null });
    },
    open(id: number) {
      leaveThread();
      const token = opening;
      const unread = shownTickets(state)?.find((ticket) => ticket.id === id)?.unread;
      set({ view: 'ticket', thread: { id, messages: null, error: null, replies: [] } });
      closeFeed = watchReplies(id, (reply) => {
        if (token !== opening || !state.thread) return;
        set({ thread: { ...state.thread, replies: [...state.thread.replies, reply] } });
      });
      void loadMessages(token, id);
      if (unread) void save(id, 'unread', false);
    },
    retryMessages() {
      if (!state.thread) return;
      set({ thread: { ...state.thread, error: null } });
      void loadMessages(opening, state.thread.id);
    },
    toggleStar(id: number) {
      const ticket = shownTickets(state)?.find((t) => t.id === id);
      if (!ticket) return;
      set({ notice: '' });
      void save(id, 'starred', !ticket.starred);
    },
    /** Closes the feed when the app goes away */
    dispose() {
      if (!closeFeed) return;
      leaveThread();
      set({ view: 'inbox', thread: null });
    },
  };
}

export type Store = ReturnType<typeof createStore>;
