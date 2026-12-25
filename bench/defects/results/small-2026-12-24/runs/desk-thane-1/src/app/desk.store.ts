import { action, computed, effect, onCleanup, signal, untrack } from 'thane';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies, type Message } from '../api.js';

export const filter = signal('');
export const tab = signal<'inbox' | 'starred'>('inbox');
/** The ticket that is open, if any: while it is, the Ticket view is shown */
export const opened = signal<number | undefined>(undefined);
export const notice = signal('');
/** The replies that arrived for the open ticket, since it was opened */
export const replies = signal<Message[]>([]);

export const tickets = computed(async () => fetchTickets());
/** What the page shows of the tickets: none until the first answer */
export const shown = computed(() => tickets() ?? []);
export const unreadCount = computed(() => shown().filter((t) => t.unread).length);
export const starredCount = computed(() => shown().filter((t) => t.starred).length);
export const inboxRows = computed(() => {
  const text = filter().toLowerCase();
  return shown().filter((t) => t.subject.toLowerCase().includes(text));
});
export const starredRows = computed(() => shown().filter((t) => t.starred));
export const openedTicket = computed(() => shown().find((t) => t.id === opened()));
export const nextTicket = computed(() => {
  const list = shown();
  const index = list.findIndex((t) => t.id === opened());
  return index >= 0 && index + 1 < list.length ? list[index + 1] : undefined;
});
export const view = computed(() => (opened() === undefined ? tab() : 'ticket'));

/** The messages of the open ticket; nothing while none is open */
export const messages = computed(async () => {
  const id = opened();
  return id === undefined ? [] : fetchMessages(id);
});
export const shownMessages = computed(() => messages() ?? []);

// A save shows its choice over the tickets at once (the framework keeps it until the tickets read after the save
// arrive), and is refused by the server: the call throws, and the choice goes back to what the server last gave.
export const starTicket = action(async (id: number, starred: boolean) => {
  tickets.optimistic((rows) => rows.map((t) => (t.id === id ? { ...t, starred } : t)), { key: `star ${id}` });
  await setStarred(id, starred);
});
export const readTicket = action(async (id: number) => {
  tickets.optimistic((rows) => rows.map((t) => (t.id === id ? { ...t, unread: false } : t)), { key: `read ${id}` });
  await markRead(id);
});

export const toggleStar = (id: number) => {
  notice('');
  const ticket = shown().find((t) => t.id === id);
  starTicket(id, !ticket?.starred);
};

export const openTicket = (id: number) => {
  opened(id);
  if (shown().find((t) => t.id === id)?.unread) readTicket(id);
};

export const showTab = (next: 'inbox' | 'starred') => {
  opened(undefined);
  tab(next);
};

export const refresh = () => {
  notice('');
  tickets.reload();
};

effect(() => {
  const error = starTicket.error();
  if (error) notice(`could not save star: ${error.message}`);
});
effect(() => {
  const error = readTicket.error();
  if (error) notice(`could not mark read: ${error.message}`);
});
effect(() => {
  // A failed read other than the first: the lists stay as they are
  const error = tickets.error();
  if (error && untrack(() => tickets()) !== undefined) notice(`could not refresh: ${error.message}`);
});
effect(() => {
  // One feed at most: the open ticket's, closed when another is opened or the view is left
  const id = opened();
  replies([]);
  if (id === undefined) return;
  const close = watchReplies(id, (reply) => replies([...replies(), reply]));
  onCleanup(close);
});
