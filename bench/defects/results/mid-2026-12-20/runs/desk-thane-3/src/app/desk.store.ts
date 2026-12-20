import { action, batch, computed, effect, onCleanup, signal, untrack } from 'thane';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';

export type View = 'inbox' | 'starred' | 'ticket';
export type Reply = { id: number; author: string; text: string };

export const view = signal<View>('inbox');
export const openId = signal<number | undefined>(undefined);
export const filter = signal('');
export const notice = signal('');

export const tickets = computed(async () => fetchTickets());
export const shown = computed(() => tickets() ?? []);
export const unreadCount = computed(() => shown().filter((ticket) => ticket.unread).length);
export const starredCount = computed(() => shown().filter((ticket) => ticket.starred).length);
export const starredTickets = computed(() => shown().filter((ticket) => ticket.starred));
export const filtered = computed(() => {
  const needle = filter().toLowerCase();
  return shown().filter((ticket) => ticket.subject.toLowerCase().includes(needle));
});
export const current = computed(() => shown().find((ticket) => ticket.id === openId()));
export const nextTicket = computed(() => {
  const rows = shown();
  const index = rows.findIndex((ticket) => ticket.id === openId());
  return index >= 0 ? rows[index + 1] : undefined;
});

export const messages = computed(async () => {
  const id = openId();
  return id === undefined ? [] : await fetchMessages(id);
});
export const replies = signal<Reply[]>([]);
export const allMessages = computed(() =>
  [...(messages() ?? []), ...replies()].map((message, key) => ({ ...message, key })),
);

effect(() => {
  const id = openId();
  replies([]);
  if (id !== undefined) {
    const close = watchReplies(id, (reply) => replies([...replies(), reply]));
    onCleanup(close);
  }
});

const saveStar = action(async (id: number, starred: boolean) => {
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, starred } : row)), {
    key: `starred ${id}`,
  });
  await setStarred(id, starred);
});
const saveRead = action(async (id: number) => {
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, unread: false } : row)), {
    key: `unread ${id}`,
  });
  await markRead(id);
});

effect(() => {
  const error = saveStar.error();
  if (error) notice(`could not save star: ${error.message}`);
});
effect(() => {
  const error = saveRead.error();
  if (error) notice(`could not mark read: ${error.message}`);
});
effect(() => {
  const error = tickets.error();
  if (error && tickets() !== undefined) notice(`could not refresh: ${error.message}`);
});

export const toggleStar = (id: number) => {
  const ticket = untrack(() => shown().find((row) => row.id === id));
  if (!ticket) return;
  notice('');
  saveStar(id, !ticket.starred);
};
export const refresh = () => {
  notice('');
  tickets.reload();
};
export const openTicket = (id: number) => {
  const ticket = untrack(() => shown().find((row) => row.id === id));
  batch(() => {
    openId(id);
    view('ticket');
  });
  if (ticket?.unread) saveRead(id);
};
export const showTab = (next: 'inbox' | 'starred') => {
  batch(() => {
    openId(undefined);
    view(next);
  });
};
