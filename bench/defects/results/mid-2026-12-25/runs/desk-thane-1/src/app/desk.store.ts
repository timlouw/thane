import { action, batch, computed, effect, signal, untrack } from 'thane';
import { fetchTickets, markRead, setStarred, type Ticket } from '../api.js';

/** One opening of a ticket: a new object each time, so its view starts again */
export type Opening = { seq: number; id: number };

export const tickets = computed(async () => await fetchTickets());
export const all = computed((): Ticket[] => tickets() ?? []);
export const unreadCount = computed(() => all().filter((ticket) => ticket.unread).length);
export const starredCount = computed(() => all().filter((ticket) => ticket.starred).length);

export const tab = signal<'inbox' | 'starred'>('inbox');
export const opening = signal<Opening | null>(null);
export const filter = signal('');
export const notice = signal('');
/** The message of a failed load while there are no tickets to show */
export const loadError = signal<string | null>(null);

const change = (id: number, mark: Partial<Ticket>) => (rows: Ticket[]) =>
  rows.map((row) => (row.id === id ? { ...row, ...mark } : row));

const saveStar = action(async (id: number, starred: boolean) => {
  tickets.optimistic(change(id, { starred }), { key: `star ${id}` });
  await setStarred(id, starred);
});
const saveRead = action(async (id: number) => {
  tickets.optimistic(change(id, { unread: false }), { key: `read ${id}` });
  await markRead(id);
});

// Only the very first read of the tickets fails without a notice
const reads = { failed: false };
effect(() => {
  const error = tickets.error();
  if (!error) return;
  const loaded = untrack(() => tickets()) !== undefined;
  if (!loaded) loadError(error.message);
  if (loaded || reads.failed) notice(`could not refresh: ${error.message}`);
  reads.failed = true;
});
effect(() => {
  const error = saveStar.error();
  if (error) notice(`could not save star: ${error.message}`);
});
effect(() => {
  const error = saveRead.error();
  if (error) notice(`could not mark read: ${error.message}`);
});

export const toggleStar = (id: number) => {
  const ticket = all().find((row) => row.id === id);
  if (!ticket) return;
  notice('');
  saveStar(id, !ticket.starred);
};

const openings = { count: 0 };
export const open = (id: number) => {
  const unread = all().some((row) => row.id === id && row.unread);
  opening({ seq: ++openings.count, id });
  if (unread) saveRead(id);
};

export const show = (view: 'inbox' | 'starred') => {
  batch(() => {
    tab(view);
    opening(null);
  });
};

export const refresh = () => {
  notice('');
  tickets.reload();
};

export const retry = () => {
  loadError(null);
  tickets.reload();
};
