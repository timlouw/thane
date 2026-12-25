import { action, computed, effect, signal, untrack } from 'thane';
import { fetchTickets, markRead, setStarred } from '../api.js';

export const view = signal<'inbox' | 'starred' | number>('inbox'); // a number is the open ticket's id
export const filter = signal('');
export const notice = signal('');

export const tickets = computed(async () => await fetchTickets());
export const all = computed(() => tickets() ?? []);
export const unreadCount = computed(() => all().filter((ticket) => ticket.unread).length);
export const starredCount = computed(() => all().filter((ticket) => ticket.starred).length);

export const toggleStar = action(async (id: number) => {
  const starred = !all().find((ticket) => ticket.id === id)?.starred;
  notice('');
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, starred } : row)), {
    key: `star ${id}`,
  });
  await setStarred(id, starred);
});

const read = action(async (id: number) => {
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, unread: false } : row)), {
    key: `read ${id}`,
  });
  await markRead(id);
});

// Each failure goes to the notice: a declined save, and every failed read but the very first
effect(() => {
  const error = toggleStar.error();
  if (error) notice(`could not save star: ${error.message}`);
});
effect(() => {
  const error = read.error();
  if (error) notice(`could not mark read: ${error.message}`);
});
let failedBefore = false;
effect(() => {
  const error = tickets.error();
  if (!error) return;
  if (failedBefore || untrack(() => tickets() !== undefined)) notice(`could not refresh: ${error.message}`);
  failedBefore = true;
});

export const openTicket = (id: number) => {
  const unread = all().find((ticket) => ticket.id === id)?.unread;
  view(id);
  if (unread) read(id);
};

export const refresh = () => {
  notice('');
  tickets.reload();
};
