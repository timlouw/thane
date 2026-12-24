import { action, computed, effect, signal } from 'thane';
import { fetchTickets, markRead, setStarred, type Ticket } from '../api.js';

/** how many reads of the tickets were started: only the first one's failure is no "could not refresh" */
let reads = 0;
export const tickets = computed(async () => {
  reads++;
  return await fetchTickets();
});
export const all = computed((): Ticket[] => tickets() ?? []);
export const notice = signal('');

const find = (id: number) => all().find((ticket) => ticket.id === id);
const mark = (rows: Ticket[], id: number, marks: Partial<Ticket>) =>
  rows.map((row) => (row.id === id ? { ...row, ...marks } : row));

const saveStar = action(async (id: number, starred: boolean) => {
  tickets.optimistic((rows) => mark(rows, id, { starred }), { key: `star ${id}` });
  await setStarred(id, starred);
});
const saveRead = action(async (id: number) => {
  tickets.optimistic((rows) => mark(rows, id, { unread: false }), { key: `read ${id}` });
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

export const toggleStar = (id: number) => {
  const ticket = find(id);
  if (!ticket) return;
  notice('');
  saveStar(id, !ticket.starred);
};
export const refresh = () => {
  notice('');
  tickets.reload();
};

export const tab = signal<'inbox' | 'starred'>('inbox');
export const filter = signal('');
/** one opening of a ticket: a new one for each, so that its view starts again */
export type Opening = { n: number; id: number };
export const openings = signal<Opening[]>([]);
let opened = 0;

export const openTicket = (id: number) => {
  const unread = find(id)?.unread;
  openings([{ n: ++opened, id }]);
  if (unread) saveRead(id);
};
export const showTab = (next: 'inbox' | 'starred') => {
  tab(next);
  openings([]);
};
