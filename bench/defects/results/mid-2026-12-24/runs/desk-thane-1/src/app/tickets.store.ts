import { action, computed, effect, signal, untrack } from 'thane';
import { fetchTickets, markRead, setStarred, type Ticket } from '../api.js';

export const tickets = computed(async () => await fetchTickets());
export const all = computed(() => tickets() ?? []);
export const unreadCount = computed(() => all().filter((ticket) => ticket.unread).length);
export const starredCount = computed(() => all().filter((ticket) => ticket.starred).length);

export const notice = signal('');
/** why there are no tickets to show; empty while they are asked for */
export const loadFailure = signal('');
/** true once the user has asked again: a failure from then on is not that of the first read */
const askedAgain = signal(false);

export const refresh = () => {
  notice('');
  askedAgain(true);
  tickets.reload();
};

export const retry = () => {
  loadFailure('');
  askedAgain(true);
  tickets.reload();
};

effect(() => {
  const error = tickets.error();
  if (!error) return;
  const loaded = untrack(() => tickets()) !== undefined;
  if (!loaded) loadFailure(error.message);
  if (loaded || untrack(() => askedAgain())) notice(`could not refresh: ${error.message}`);
});

export const saveStar = action(async (id: number, starred: boolean) => {
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, starred } : row)), {
    key: `star ${id}`,
  });
  await setStarred(id, starred);
});

export const saveRead = action(async (id: number) => {
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, unread: false } : row)), {
    key: `read ${id}`,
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

const find = (id: number) => all().find((ticket) => ticket.id === id);

export const toggleStar = (id: number) => {
  const ticket = find(id);
  if (!ticket) return;
  notice('');
  saveStar(id, !ticket.starred);
};

export const view = signal<'inbox' | 'starred' | 'ticket'>('inbox');
export const openId = signal(0);
export const filter = signal('');

export const openTicket = (id: number) => {
  openId(id);
  view('ticket');
  if (find(id)?.unread) saveRead(id);
};

export const label = (ticket: Ticket) => {
  const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean).join(', ');
  return marks ? `${ticket.subject} (${marks})` : ticket.subject;
};
