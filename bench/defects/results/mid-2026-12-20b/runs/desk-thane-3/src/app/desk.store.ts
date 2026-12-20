import { action, computed, effect, signal } from 'thane';
import { fetchTickets, markRead, setStarred } from '../api.js';
import type { Ticket } from '../api.js';

export type { Ticket };

export const tickets = computed(async () => fetchTickets());
export const shown = computed(() => tickets() ?? []);
export const unreadCount = computed(() => shown().filter((ticket) => ticket.unread).length);
export const starredCount = computed(() => shown().filter((ticket) => ticket.starred).length);

export const notice = signal('');
export const view = signal<'inbox' | 'starred' | 'ticket'>('inbox');
export const openId = signal(0);
export const filter = signal('');

export const inboxRows = computed(() => {
  const text = filter().toLowerCase();
  return shown().filter((ticket) => ticket.subject.toLowerCase().includes(text));
});
export const starredRows = computed(() => shown().filter((ticket) => ticket.starred));

effect(() => {
  const error = tickets.error();
  if (error !== undefined && tickets() !== undefined) notice(`could not refresh: ${error.message}`);
});

const saveStar = action(async (id: number, starred: boolean) => {
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, starred } : row)), {
    key: `star ${id}`,
  });
  try {
    await setStarred(id, starred);
  } catch (error) {
    notice(`could not save star: ${(error as Error).message}`);
    throw error;
  }
});

const saveRead = action(async (id: number) => {
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, unread: false } : row)), {
    key: `read ${id}`,
  });
  try {
    await markRead(id);
  } catch (error) {
    notice(`could not mark read: ${(error as Error).message}`);
    throw error;
  }
});

export const errors = computed(() => saveStar.error() ?? saveRead.error());

export const toggleStar = (ticket: Ticket) => {
  notice('');
  saveStar(ticket.id, !ticket.starred);
};

export const refresh = () => {
  notice('');
  tickets.reload();
};

export const open = (id: number) => {
  const ticket = shown().find((row) => row.id === id);
  openId(id);
  view('ticket');
  if (ticket?.unread) saveRead(id);
};

export const next = computed(() => {
  const rows = shown();
  const index = rows.findIndex((row) => row.id === openId());
  return index >= 0 ? rows[index + 1] : undefined;
});
