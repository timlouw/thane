import { action, computed, signal } from 'thane';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';

export type Ticket = { id: number; subject: string; unread: boolean; starred: boolean };
export type Line = { k: number; author: string; text: string };
type Reply = { id: number; author: string; text: string };

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const view = signal<'inbox' | 'starred' | 'ticket'>('inbox');
export const filter = signal('');
export const notice = signal('');

// what the server last gave
const base = signal<Ticket[] | undefined>(undefined);
export const loadState = signal<'loading' | 'error' | 'ready'>('loading');
export const loadError = signal('');

// what the user chose, until its saves are done
const starChoice = signal<Record<number, boolean>>({});
const readChoice = signal<Record<number, boolean>>({});
const holds = new Map<string, number>();

const choose = (kind: 's' | 'r', id: number, value: boolean): void => {
  const key = `${kind}${id}`;
  holds.set(key, (holds.get(key) ?? 0) + 1);
  if (kind === 's') starChoice({ ...starChoice(), [id]: value });
  else readChoice({ ...readChoice(), [id]: value });
};
const release = (kind: 's' | 'r', id: number): void => {
  const key = `${kind}${id}`;
  const left = (holds.get(key) ?? 1) - 1;
  if (left > 0) {
    holds.set(key, left);
    return;
  }
  holds.delete(key);
  const choices = { ...(kind === 's' ? starChoice() : readChoice()) };
  delete choices[id];
  if (kind === 's') starChoice(choices);
  else readChoice(choices);
};

export const tickets = computed(() =>
  (base() ?? []).map((ticket) => ({
    ...ticket,
    starred: starChoice()[ticket.id] ?? ticket.starred,
    unread: readChoice()[ticket.id] ?? ticket.unread,
  })),
);
export const unreadCount = computed(() => tickets().filter((ticket) => ticket.unread).length);
export const starredCount = computed(() => tickets().filter((ticket) => ticket.starred).length);
export const inboxRows = computed(() => {
  const text = filter().toLowerCase();
  return tickets().filter((ticket) => ticket.subject.toLowerCase().includes(text));
});
export const starredRows = computed(() => tickets().filter((ticket) => ticket.starred));

let fetchSeq = 0;
let appliedSeq = 0;
export const loadTickets = action(async () => {
  const seq = ++fetchSeq;
  if (base() === undefined) {
    loadState('loading');
    loadError('');
  }
  try {
    const list = await fetchTickets();
    if (seq > appliedSeq) {
      appliedSeq = seq;
      base(list);
      loadState('ready');
    }
  } catch (error) {
    if (seq < appliedSeq) return;
    if (base() === undefined) {
      loadState('error');
      loadError(message(error));
    } else {
      notice(`could not refresh: ${message(error)}`);
    }
  }
});
export const refresh = (): void => {
  notice('');
  loadTickets();
};

export const toggleStar = action(async (id: number) => {
  notice('');
  const ticket = tickets().find((one) => one.id === id);
  if (!ticket) return;
  const value = !ticket.starred;
  choose('s', id, value);
  try {
    await setStarred(id, value);
  } catch (error) {
    release('s', id);
    notice(`could not save star: ${message(error)}`);
    return;
  }
  await loadTickets();
  release('s', id);
});

const saveRead = action(async (id: number) => {
  choose('r', id, false);
  try {
    await markRead(id);
  } catch (error) {
    release('r', id);
    notice(`could not mark read: ${message(error)}`);
    return;
  }
  await loadTickets();
  release('r', id);
});

// the open ticket
export const openId = signal<number | undefined>(undefined);
export const messagesState = signal<'loading' | 'error' | 'ready'>('loading');
export const messagesError = signal('');
const loaded = signal<Reply[]>([]);
const replies = signal<Reply[]>([]);
let openToken = 0;
let messageSeq = 0;
let closeFeed: (() => void) | undefined;

export const lines = computed((): Line[] =>
  [...loaded(), ...replies()].map((one, k) => ({ k, author: one.author, text: one.text })),
);
export const current = computed(() => tickets().find((ticket) => ticket.id === openId()));
export const nextId = computed(() => {
  const list = base() ?? [];
  const at = list.findIndex((ticket) => ticket.id === openId());
  return at >= 0 ? list[at + 1]?.id : undefined;
});

const loadMessages = action(async (id: number) => {
  const seq = ++messageSeq;
  const token = openToken;
  messagesState('loading');
  try {
    const list = await fetchMessages(id);
    if (token === openToken && seq === messageSeq) {
      loaded(list);
      messagesState('ready');
    }
  } catch (error) {
    if (token === openToken && seq === messageSeq) {
      messagesError(message(error));
      messagesState('error');
    }
  }
});
export const retryMessages = (): void => {
  const id = openId();
  if (id !== undefined) loadMessages(id);
};

const leave = (): void => {
  if (closeFeed) closeFeed();
  closeFeed = undefined;
  openToken++;
  openId(undefined);
  loaded([]);
  replies([]);
};

export const openTicket = (id: number): void => {
  leave();
  const token = openToken;
  openId(id);
  view('ticket');
  messagesState('loading');
  closeFeed = watchReplies(id, (reply) => {
    if (token === openToken) replies([...replies(), reply]);
  });
  loadMessages(id);
  if (tickets().find((ticket) => ticket.id === id)?.unread) saveRead(id);
};

export const showTab = (tab: 'inbox' | 'starred'): void => {
  leave();
  view(tab);
};

export const starOpen = (): void => {
  const id = openId();
  if (id !== undefined) toggleStar(id);
};
