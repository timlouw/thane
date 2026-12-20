import { action, computed, effect, signal, untrack } from 'thane';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';

export type Ticket = { id: number; subject: string; unread: boolean; starred: boolean };
export type Message = { id: number; author: string; text: string };

export const view = signal<'inbox' | 'starred' | 'ticket'>('inbox');
export const openId = signal<number | undefined>(undefined);
export const filter = signal('');
export const notice = signal('');
export const dismissed = signal(false);
export const replies = signal<Message[]>([]);

export const tickets = computed(async () => fetchTickets());
export const shown = computed(() => tickets() ?? []);
export const unreadCount = computed(() => shown().filter((t) => t.unread).length);
export const starredCount = computed(() => shown().filter((t) => t.starred).length);
export const starredList = computed(() => shown().filter((t) => t.starred));
export const inboxList = computed(() => {
  const f = filter().toLowerCase();
  return shown().filter((t) => t.subject.toLowerCase().includes(f));
});
export const current = computed(() => shown().find((t) => t.id === openId()));
export const nextId = computed(() => {
  const list = shown();
  const i = list.findIndex((t) => t.id === openId());
  return i >= 0 && i < list.length - 1 ? list[i + 1]!.id : undefined;
});

export const messages = computed(async () => {
  const id = openId();
  return id === undefined ? [] : await fetchMessages(id);
});

effect(() => {
  const id = openId();
  if (id === undefined) return;
  replies([]);
  const close = watchReplies(id, (reply) => {
    if (openId() === id) replies([...untrack(replies), reply]);
  });
  onCleanupClose(close);
});
import { onCleanup } from 'thane';
function onCleanupClose(close: () => void) {
  onCleanup(close);
}

export const saveStar = action(async (ticket: Ticket) => {
  const starred = !ticket.starred;
  tickets.optimistic((rows) => rows.map((r) => (r.id === ticket.id ? { ...r, starred } : r)), {
    key: `star ${ticket.id}`,
  });
  try {
    await setStarred(ticket.id, starred);
  } catch (error) {
    notice(`could not save star: ${(error as Error).message}`);
    throw error;
  }
});

export const saveRead = action(async (id: number) => {
  tickets.optimistic((rows) => rows.map((r) => (r.id === id ? { ...r, unread: false } : r)), {
    key: `read ${id}`,
  });
  try {
    await markRead(id);
  } catch (error) {
    notice(`could not mark read: ${(error as Error).message}`);
    throw error;
  }
});

export function star(ticket: Ticket) {
  notice('');
  dismissed(true);
  saveStar(ticket);
}
export function refresh() {
  notice('');
  dismissed(false);
  tickets.reload();
}
export function openTicket(id: number) {
  replies([]);
  openId(id);
  view('ticket');
  const t = shown().find((x) => x.id === id);
  if (t && t.unread) saveRead(id);
}
export function showTab(tab: 'inbox' | 'starred') {
  openId(undefined);
  view(tab);
}
