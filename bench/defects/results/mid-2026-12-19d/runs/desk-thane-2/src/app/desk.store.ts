import { action, batch, computed, effect, signal } from 'thane';
import { fetchTickets, markRead, setStarred, watchReplies } from '../api.js';

export type Ticket = { id: number; subject: string; unread: boolean; starred: boolean };
type Reply = { id: number; author: string; text: string };

export const tickets = computed(async (signal) => {
  void signal;
  return fetchTickets();
});
export const notice = signal('');
export const view = signal<'inbox' | 'starred' | 'ticket'>('inbox');
export const openId = signal(0);
export const openSeq = signal(0);
export const filter = signal('');

effect(() => {
  const error = tickets.error();
  if (error && tickets() !== undefined) notice(`could not refresh: ${error.message}`);
});

export const rows = computed<Ticket[]>(() => tickets() ?? []);
export const unreadCount = computed(() => rows().filter((t) => t.unread).length);
export const starredCount = computed(() => rows().filter((t) => t.starred).length);
export const inboxRows = computed(() => {
  const needle = filter().toLowerCase();
  return rows().filter((t) => t.subject.toLowerCase().includes(needle));
});
export const starredRows = computed(() => rows().filter((t) => t.starred));
export const opens = computed(() => (view() === 'ticket' ? [{ seq: openSeq(), id: openId() }] : []));

export const label = (t: Ticket): string =>
  t.subject + (t.unread ? (t.starred ? ' (unread, starred)' : ' (unread)') : t.starred ? ' (starred)' : '');

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const saveStar = action(async (id: number, value: boolean) => {
  tickets.optimistic((list) => list.map((t) => (t.id === id ? { ...t, starred: value } : t)), { key: `s${id}` });
  try {
    await setStarred(id, value);
  } catch (e) {
    notice(`could not save star: ${messageOf(e)}`);
    throw e;
  }
});

const saveRead = action(async (id: number) => {
  tickets.optimistic((list) => list.map((t) => (t.id === id ? { ...t, unread: false } : t)), { key: `r${id}` });
  try {
    await markRead(id);
  } catch (e) {
    notice(`could not mark read: ${messageOf(e)}`);
    throw e;
  }
});

export const savingErrors = computed(() => saveStar.error()?.message ?? saveRead.error()?.message ?? '');

export const refresh = (): void => {
  notice('');
  tickets.reload();
};
export const retryTickets = (): void => {
  tickets.reload();
};

export const toggleStar = (id: number): void => {
  notice('');
  const t = rows().find((x) => x.id === id);
  if (t) saveStar(id, !t.starred);
};

export const openTicket = (id: number): void => {
  const t = rows().find((x) => x.id === id);
  batch(() => {
    openId(id);
    openSeq(openSeq() + 1);
    view('ticket');
  });
  if (t && t.unread) saveRead(id);
};

export const showTab = (tab: 'inbox' | 'starred'): void => {
  view(tab);
};

export const nextTicket = (id: number): Ticket | undefined => {
  const list = rows();
  const i = list.findIndex((t) => t.id === id);
  return i >= 0 ? list[i + 1] : undefined;
};

let closeFeed: (() => void) | undefined;
export const startFeed = (id: number, listener: (reply: Reply) => void): (() => void) => {
  closeFeed?.();
  const mine = watchReplies(id, listener);
  const close = (): void => {
    mine();
    if (closeFeed === close) closeFeed = undefined;
  };
  closeFeed = close;
  return close;
};
