import { action, computed, effect, onCleanup, signal } from 'thane';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';

export type Ticket = { id: number; subject: string; unread: boolean; starred: boolean };
type Choice = Record<number, { value: boolean; n: number }>;

const server = signal<Ticket[] | undefined>(undefined);
const loadError = signal('');
const stars = signal<Choice>({});
const reads = signal<Choice>({});
export const notice = signal('');
export const view = signal<'inbox' | 'starred' | 'ticket'>('inbox');
export const openId = signal<number | undefined>(undefined);
export const filter = signal('');

let started = 0;
let applied = 0;

export const tickets = computed(() =>
  (server() ?? []).map((t) => ({
    ...t,
    starred: stars()[t.id]?.value ?? t.starred,
    unread: reads()[t.id]?.value ?? t.unread,
  })),
);
export const ticketsState = computed(() =>
  server() !== undefined ? 'ready' : loadError() === '' ? 'loading' : 'error',
);
export const ticketsError = computed(() => loadError());
export const unreadCount = computed(() => tickets().filter((t) => t.unread).length);
export const starredCount = computed(() => tickets().filter((t) => t.starred).length);
export const inboxRows = computed(() => {
  const text = filter().toLowerCase();
  return tickets().filter((t) => t.subject.toLowerCase().includes(text));
});
export const starredRows = computed(() => tickets().filter((t) => t.starred));
export const current = computed(() => tickets().find((t) => t.id === openId()));
export const nextTicket = computed(() => {
  const list = server() ?? [];
  const at = list.findIndex((t) => t.id === openId());
  return at >= 0 ? list[at + 1] : undefined;
});

export const label = (t: Ticket): string =>
  t.unread && t.starred ? `${t.subject} (unread, starred)` : t.unread ? `${t.subject} (unread)` : t.starred ? `${t.subject} (starred)` : t.subject;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const begin = (target: typeof stars, id: number, value: boolean) => {
  const old = target()[id];
  target({ ...target(), [id]: { value, n: (old?.n ?? 0) + 1 } });
};
const settle = (target: typeof stars, id: number) => {
  const old = target()[id];
  if (!old) return;
  const next = { ...target() };
  if (old.n <= 1) delete next[id];
  else next[id] = { value: old.value, n: old.n - 1 };
  target(next);
};

const pull = action(async (kind: 'first' | 'refresh' | 'save', id: number, what: 'star' | 'read') => {
  const seq = ++started;
  if (kind !== 'save' && server() === undefined) loadError('');
  try {
    const list = await fetchTickets();
    if (seq > applied) {
      applied = seq;
      server(list);
    }
  } catch (e) {
    if (server() === undefined) loadError(message(e));
    else {
      notice(`could not refresh: ${message(e)}`);
      if (kind === 'save') {
        const target = what === 'star' ? stars : reads;
        const choice = target()[id];
        if (choice) {
          server((server() ?? []).map((t) => (t.id === id ? { ...t, [what === 'star' ? 'starred' : 'unread']: choice.value } : t)));
        }
      }
    }
  }
  if (kind === 'save') settle(what === 'star' ? stars : reads, id);
});

export const loadTickets = () => pull('first', 0, 'star');
export const refresh = () => {
  notice('');
  pull('refresh', 0, 'star');
};

export const saveStar = action(async (id: number, value: boolean) => {
  begin(stars, id, value);
  try {
    await setStarred(id, value);
  } catch (e) {
    notice(`could not save star: ${message(e)}`);
    settle(stars, id);
    return;
  }
  await pull('save', id, 'star');
});

export const saveRead = action(async (id: number) => {
  begin(reads, id, false);
  try {
    await markRead(id);
  } catch (e) {
    notice(`could not mark read: ${message(e)}`);
    settle(reads, id);
    return;
  }
  await pull('save', id, 'read');
});

export const toggleStar = (id: number) => {
  notice('');
  const t = tickets().find((x) => x.id === id);
  if (t) saveStar(id, !t.starred);
};

export const open = (id: number) => {
  view('ticket');
  openId(id);
  const t = tickets().find((x) => x.id === id);
  if (t && t.unread) saveRead(id);
};
export const show = (v: 'inbox' | 'starred') => {
  view(v);
  openId(undefined);
};

export const messages = computed(async () => {
  const id = openId();
  if (id === undefined) return { id: -1, list: [] };
  return { id, list: await fetchMessages(id) };
});
export const loadedMessages = computed(() => {
  if (messages.loading()) return undefined;
  const v = messages();
  return v && v.id === openId() ? v.list : undefined;
});

export const replies = signal<{ id: number; author: string; text: string }[]>([]);
effect(() => {
  const id = openId();
  replies([]);
  if (id === undefined) return;
  const close = watchReplies(id, (reply) => replies([...replies(), reply]));
  onCleanup(close);
});

loadTickets();
