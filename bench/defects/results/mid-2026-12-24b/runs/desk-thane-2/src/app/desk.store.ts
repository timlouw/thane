import { action, computed, effect, signal, untrack } from 'thane';
import { fetchTickets, markRead, setStarred } from '../api.js';
import type { Ticket } from '../api.js';

export const tickets = computed(async () => await fetchTickets());
export const all = computed(() => tickets() ?? []);
export const unreadCount = computed(() => all().filter((ticket) => ticket.unread).length);
export const starredCount = computed(() => all().filter((ticket) => ticket.starred).length);

export const notice = signal('');
/** The message of the read that left the lists without tickets */
export const loadFailure = signal<string | undefined>(undefined);
export const filter = signal('');
export const list = signal<'inbox' | 'starred'>('inbox');
/** The ticket the view shows. Each opening has its own number, so the view starts again */
export const current = signal<{ id: number; opening: number } | null>(null);
let openings = 0;

// Every read of the tickets that ends: the first failure shows in the lists only, later ones in the notice
let answered = false;
effect(() => {
  if (tickets.loading()) return;
  const failed = tickets.error();
  untrack(() => {
    if (failed) {
      if (answered) notice(`could not refresh: ${failed.message}`);
      if (!tickets() && loadFailure() === undefined) loadFailure(failed.message);
    }
    answered = true;
  });
});

const saveStar = action(async (id: number, starred: boolean) => {
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, starred } : row)), {
    key: `star ${id}`,
  });
  await setStarred(id, starred);
});

const saveRead = action(async (id: number) => {
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, unread: false } : row)), {
    key: `read ${id}`,
  });
  await markRead(id);
});

// Each failed save writes the notice, whatever else has failed before it
effect(() => {
  const failed = saveStar.error();
  if (failed) untrack(() => notice(`could not save star: ${failed.message}`));
});
effect(() => {
  const failed = saveRead.error();
  if (failed) untrack(() => notice(`could not mark read: ${failed.message}`));
});

export const toggleStar = (ticket: Ticket) => {
  notice('');
  saveStar(ticket.id, !ticket.starred);
};

export const open = (ticket: Ticket) => {
  current({ id: ticket.id, opening: ++openings });
  if (ticket.unread) saveRead(ticket.id);
};

export const show = (view: 'inbox' | 'starred') => {
  list(view);
  current(null);
};

export const refresh = () => {
  notice('');
  tickets.reload();
};

export const retry = () => {
  loadFailure(undefined);
  tickets.reload();
};
