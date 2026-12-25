import { action, batch, computed, effect, signal, untrack } from 'thane';
import { fetchTickets, markRead, setStarred, type Ticket } from '../api.js';

export const tickets = computed(async () => await fetchTickets());
export const all = computed(() => tickets() ?? []);
export const unreadCount = computed(() => all().filter((t) => t.unread).length);
export const starredCount = computed(() => all().filter((t) => t.starred).length);
export const starredTickets = computed(() => all().filter((t) => t.starred));
export const filter = signal('');
export const filtered = computed(() => {
  const wanted = filter().toLowerCase();
  return all().filter((t) => t.subject.toLowerCase().includes(wanted));
});

export const tab = signal<'inbox' | 'starred'>('inbox');
export const openId = signal<number | undefined>(undefined);
export const notice = signal('');

// The requests of each ticket's star that have not answered
const starSaves = new Map<number, Set<Promise<unknown>>>();

const saveStar = action(async (id: number, starred: boolean) => {
  tickets.optimistic((rows) => rows.map((t) => (t.id === id ? { ...t, starred } : t)), { key: `star ${id}` });
  const saves = starSaves.get(id) ?? new Set<Promise<unknown>>();
  starSaves.set(id, saves);
  const earlier = [...saves];
  const request = setStarred(id, starred);
  saves.add(request);
  const answered = () => void saves.delete(request);
  request.then(answered, answered);
  await request;
  const unanswered = earlier.filter((save) => saves.has(save));
  if (unanswered.length) {
    // An earlier save can still change the server: this choice stays shown until that one has answered too
    tickets.reload();
    await Promise.allSettled(unanswered);
  }
});

const saveRead = action(async (id: number) => {
  tickets.optimistic((rows) => rows.map((t) => (t.id === id ? { ...t, unread: false } : t)), { key: `read ${id}` });
  await markRead(id);
});

// Whether the tickets have been asked for again by hand: the failure of such a read is not the first one's
let askedAgain = false;
export const reread = () => {
  askedAgain = true;
  tickets.reload();
};
export const refresh = () => {
  notice('');
  reread();
};

effect(() => {
  const error = tickets.error();
  if (error && (askedAgain || untrack(() => tickets()) !== undefined)) notice(`could not refresh: ${error.message}`);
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
  notice('');
  const ticket = all().find((t) => t.id === id);
  if (ticket) saveStar(id, !ticket.starred);
};

export const openTicket = (id: number) => {
  const ticket = all().find((t) => t.id === id);
  openId(id);
  if (ticket?.unread) saveRead(id);
};

export const showTab = (next: 'inbox' | 'starred') => {
  batch(() => {
    tab(next);
    openId(undefined);
  });
};

export const label = (ticket: Ticket) => {
  const marks = [ticket.unread ? 'unread' : '', ticket.starred ? 'starred' : ''].filter(Boolean).join(', ');
  return marks ? `${ticket.subject} (${marks})` : ticket.subject;
};
