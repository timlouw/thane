// The desk's state, which every view reads: the tickets, the view, the ticket that is open and the filter. A store
// outlives the views, so the filter keeps its text while another view shows. A star and a read mark are actions
// that show the choice over the tickets with optimistic() until the tickets have been read again. Each is given a
// key of its own: a star and a read mark of one ticket are two choices, and of two stars of one ticket the later
// shows, whichever save ends first.
import { action, computed, effect, signal, untrack } from 'thane';
import { type Ticket, fetchTickets, markRead, setStarred } from '../api.js';

export const tickets = computed(async () => fetchTickets());
export const view = signal<'inbox' | 'starred' | 'ticket'>('inbox');
export const openId = signal<number | undefined>(undefined);
export const filter = signal('');

export const shown = computed(() => tickets() ?? []);
export const unreadCount = computed(() => shown().filter((ticket) => ticket.unread).length);
export const starredTickets = computed(() => shown().filter((ticket) => ticket.starred));
export const matching = computed(() =>
  shown().filter((ticket) => ticket.subject.toLowerCase().includes(filter().toLowerCase())),
);
export const opened = computed(() => shown().find((ticket) => ticket.id === openId()));
export const next = computed(() => {
  const at = shown().findIndex((ticket) => ticket.id === openId());
  return at === -1 ? undefined : shown()[at + 1];
});

export const saveStar = action(async (id: number, starred: boolean) => {
  tickets.optimistic((all) => all.map((ticket) => (ticket.id === id ? { ...ticket, starred } : ticket)), {
    key: `star ${id}`,
  });
  await setStarred(id, starred);
});
export const saveRead = action(async (id: number) => {
  tickets.optimistic((all) => all.map((ticket) => (ticket.id === id ? { ...ticket, unread: false } : ticket)), {
    key: `read ${id}`,
  });
  await markRead(id);
});

// The notice is the last failure: each failure writes it as it comes, and a star or a refresh clears it
export const notice = signal('');
effect(() => {
  const error = saveStar.error();
  if (error) notice(`could not save star: ${error.message}`);
});
effect(() => {
  const error = saveRead.error();
  if (error) notice(`could not mark read: ${error.message}`);
});
effect(() => {
  // A first load that fails shows in the lists, not here
  const error = tickets.error();
  if (error && untrack(() => tickets()) !== undefined) notice(`could not refresh: ${error.message}`);
});

export const star = (ticket: Ticket): void => {
  notice('');
  saveStar(ticket.id, !ticket.starred);
};
export const refresh = (): void => {
  notice('');
  tickets.reload();
};
export const open = (ticket: Ticket): void => {
  openId(ticket.id);
  view('ticket');
  if (ticket.unread) saveRead(ticket.id);
};
