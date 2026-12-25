import { action, computed, effect, onCleanup, signal } from 'thane';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies, type Message } from '../api.js';

// The tickets as the server last gave them. Reloading them is what a computed does; the user's own choices are
// shown over them by the actions below (optimistic values), until the server has answered them.
export const tickets = computed(async () => fetchTickets());

// What the page shows of the tickets: the loaded list, with the choices made over it
export const shown = computed(() => tickets() ?? []);
export const unreadCount = computed(() => shown().filter((t) => t.unread).length);
export const starredCount = computed(() => shown().filter((t) => t.starred).length);
export const starredRows = computed(() => shown().filter((t) => t.starred));
export const subjectFilter = signal('');
export const inboxRows = computed(() => {
  const text = subjectFilter().toLowerCase();
  return shown().filter((t) => t.subject.toLowerCase().includes(text));
});

export const page = signal<'inbox' | 'starred' | 'ticket'>('inbox');
export const openId = signal<number | null>(null);
export const openedTicket = computed(() => shown().find((t) => t.id === openId()));
export const hasNext = computed(() => {
  const list = shown();
  const index = list.findIndex((t) => t.id === openId());
  return index >= 0 && index + 1 < list.length;
});

// The messages of the open ticket: asked again each time a ticket is opened (a null id asks nothing)
export const messagesOf = computed(async (): Promise<Message[]> => {
  const id = openId();
  if (id === null) return [];
  return fetchMessages(id);
});

// The replies that arrived while the open ticket is shown, in arrival order
const replies = signal<Message[]>([]);
export const thread = computed(() => [...(messagesOf() ?? []), ...replies()]);

// One feed at a time: the feed of the open ticket, closed when another ticket is opened or none is
effect(() => {
  const id = openId();
  replies([]);
  if (id !== null) {
    const close = watchReplies(id, (reply) => {
      if (openId() === id) replies([...replies(), reply]);
    });
    onCleanup(close);
  }
});

// The message of the last failure, until the next click on a star or on refresh
export const failure = signal('');

// A save: the choice is shown at once, and the tickets reload when it is accepted (an action that returns
// reloads what it put a value over); a declined save throws, which takes the choice away again
export const starSave = action(async (id: number, starred: boolean) => {
  tickets.optimistic((rows) => rows.map((t) => (t.id === id ? { ...t, starred } : t)), { key: `star ${id}` });
  await setStarred(id, starred);
});
export const readSave = action(async (id: number) => {
  tickets.optimistic((rows) => rows.map((t) => (t.id === id ? { ...t, unread: false } : t)), { key: `read ${id}` });
  await markRead(id);
});

effect(() => {
  const error = starSave.error();
  if (error) failure(`could not save star: ${error.message}`);
});
effect(() => {
  const error = readSave.error();
  if (error) failure(`could not mark read: ${error.message}`);
});
effect(() => {
  const error = tickets.error();
  if (error && tickets() !== undefined) failure(`could not refresh: ${error.message}`);
});

export const toggleStar = (id: number) => {
  failure('');
  const starred = shown().find((t) => t.id === id)?.starred ?? false;
  void starSave(id, !starred);
};

export const toggleOpen = () => {
  const id = openId();
  if (id !== null) toggleStar(id);
};

export const refresh = () => {
  failure('');
  tickets.reload();
};

export const showPage = (next: 'inbox' | 'starred') => {
  openId(null);
  page(next);
};

export const showTicket = (id: number) => {
  const ticket = shown().find((t) => t.id === id);
  openId(id);
  page('ticket');
  if (ticket?.unread) void readSave(id);
};

export const openNext = () => {
  const list = shown();
  const index = list.findIndex((t) => t.id === openId());
  const next = list[index + 1];
  if (index >= 0 && next) showTicket(next.id);
};
