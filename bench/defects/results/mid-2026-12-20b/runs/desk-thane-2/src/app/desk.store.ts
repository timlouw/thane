import { action, computed, effect, onCleanup, signal } from 'thane';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';

export type View = 'inbox' | 'starred' | 'ticket';

export const view = signal<View>('inbox');
export const filter = signal('');
export const notice = signal('');
export const openId = signal<number | undefined>(undefined);
export const replies = signal<{ id: number; author: string; text: string }[]>([]);

export const tickets = computed(async () => fetchTickets());
export const shown = computed(() => tickets() ?? []);
export const unreadCount = computed(() => shown().filter((t) => t.unread).length);
export const starredCount = computed(() => shown().filter((t) => t.starred).length);
export const filtered = computed(() => {
  const needle = filter().toLowerCase();
  return shown().filter((t) => t.subject.toLowerCase().includes(needle));
});
export const starredList = computed(() => shown().filter((t) => t.starred));
export const current = computed(() => shown().find((t) => t.id === openId()));
export const nextId = computed(() => {
  const list = shown();
  const index = list.findIndex((t) => t.id === openId());
  return index >= 0 && index + 1 < list.length ? list[index + 1].id : undefined;
});

const viewedId = computed(() => (view() === 'ticket' ? openId() : undefined));
export const messages = computed(async () => {
  const id = viewedId();
  if (id === undefined) return [];
  return fetchMessages(id);
});

effect(() => {
  const id = viewedId();
  if (id === undefined) return;
  const close = watchReplies(id, (reply) => {
    if (viewedId() === id) replies([...replies(), reply]);
  });
  onCleanup(close);
});

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const toggleStar = action(async (id: number) => {
  const ticket = shown().find((t) => t.id === id);
  if (!ticket) return;
  const starred = !ticket.starred;
  notice('');
  tickets.optimistic((rows) => rows.map((r) => (r.id === id ? { ...r, starred } : r)), { key: `star ${id}` });
  try {
    await setStarred(id, starred);
  } catch (e) {
    notice(`could not save star: ${message(e)}`);
    throw e;
  }
});

export const read = action(async (id: number) => {
  tickets.optimistic((rows) => rows.map((r) => (r.id === id ? { ...r, unread: false } : r)), { key: `unread ${id}` });
  try {
    await markRead(id);
  } catch (e) {
    notice(`could not mark read: ${message(e)}`);
    throw e;
  }
});

export const refresh = action(async () => {
  notice('');
  tickets.reload();
  try {
    await tickets.load();
  } catch (e) {
    notice(`could not refresh: ${message(e)}`);
  }
});

export const retryTickets = () => tickets.reload();
export const retryMessages = () => messages.reload();

export const show = (next: 'inbox' | 'starred') => {
  view(next);
  openId(undefined);
  replies([]);
};

export const open = (id: number) => {
  const ticket = shown().find((t) => t.id === id);
  replies([]);
  openId(id);
  view('ticket');
  if (ticket?.unread) read(id);
};
