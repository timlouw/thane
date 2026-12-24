import { action, batch, computed, effect, signal } from 'thane';
import { fetchTickets, markRead, setStarred, type Ticket } from '../api.js';

/** how many reads of the tickets have started: a failure of the first is shown by the lists, not the notice */
let reads = 0;
export const tickets = computed(async () => {
  reads++;
  return await fetchTickets();
});
export const all = computed(() => tickets() ?? []);
export const unreadCount = computed(() => all().filter((ticket) => ticket.unread).length);
export const starredCount = computed(() => all().filter((ticket) => ticket.starred).length);

export const filter = signal('');
export const filtered = computed(() => {
  const wanted = filter().toLowerCase();
  return all().filter((ticket) => ticket.subject.toLowerCase().includes(wanted));
});
export const starred = computed(() => all().filter((ticket) => ticket.starred));

export const tab = signal<'inbox' | 'starred'>('inbox');
export const openId = signal<number | undefined>(undefined);
export const notice = signal('');

export const saveStar = action(async (id: number, value: boolean) => {
  notice('');
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, starred: value } : row)), {
    key: `star ${id}`,
  });
  await setStarred(id, value);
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
effect(() => {
  const error = tickets.error();
  if (error && reads > 1) notice(`could not refresh: ${error.message}`);
});

export const toggleStar = (ticket: Ticket) => {
  saveStar(ticket.id, !ticket.starred);
};
export const openTicket = (ticket: Ticket) => {
  batch(() => {
    openId(ticket.id);
    if (ticket.unread) saveRead(ticket.id);
  });
};
export const showTab = (next: 'inbox' | 'starred') => {
  batch(() => {
    tab(next);
    openId(undefined);
  });
};
export const refresh = () => {
  notice('');
  tickets.reload();
};

export const label = (ticket: Ticket) => {
  const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean).join(', ');
  return marks ? `${ticket.subject} (${marks})` : ticket.subject;
};
