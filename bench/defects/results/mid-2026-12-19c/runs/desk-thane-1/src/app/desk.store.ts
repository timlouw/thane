import { action, batch, computed, effect, onCleanup, signal } from 'thane';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';
import type { Message, Ticket } from '../api.js';

export type View = 'inbox' | 'starred' | 'ticket';
type Loaded = { status: 'loading' | 'ready' | 'error'; items: Message[]; error: string };

const server = signal<Ticket[] | undefined>(undefined);
export const status = signal<'loading' | 'ready' | 'error'>('loading');
export const statusError = signal('');
export const notice = signal('');
export const filter = signal('');
export const view = signal<View>('inbox');
export const openId = signal(0);
const overlay = signal<Record<string, boolean>>({});
const replies = signal<Message[]>([]);
export const msgState = signal<Loaded>({ status: 'loading', items: [], error: '' });

export const shown = computed<Ticket[]>(() => {
  const ov = overlay();
  return (server() ?? []).map((t) => ({
    ...t,
    unread: ov['r' + t.id] ? false : t.unread,
    starred: ov['s' + t.id] ?? t.starred,
  }));
});
export const unreadCount = computed(() => shown().filter((t) => t.unread).length);
export const starredCount = computed(() => shown().filter((t) => t.starred).length);
export const inboxRows = computed(() => {
  const q = filter().toLowerCase();
  return shown().filter((t) => t.subject.toLowerCase().includes(q));
});
export const starredRows = computed(() => shown().filter((t) => t.starred));
export const current = computed(() => shown().find((t) => t.id === openId()) ?? null);
export const nextTicket = computed(() => {
  const list = shown();
  const at = list.findIndex((t) => t.id === openId());
  return at < 0 ? null : (list[at + 1] ?? null);
});
export const messageRows = computed(() => {
  const state = msgState();
  if (state.status !== 'ready') return [];
  return [...state.items, ...replies()].map((m, i) => ({ key: i, label: `${m.author}: ${m.text}` }));
});

export const label = (t: Ticket): string =>
  t.subject + (t.unread && t.starred ? ' (unread, starred)' : t.unread ? ' (unread)' : t.starred ? ' (starred)' : '');

// saves in flight or waiting for their re-read, per key
const counts = new Map<string, number>();
const latest = new Map<string, number>();
let waiting: { key: string; seq: number }[] = [];
let fetchSeq = 0;
let applied = 0;
let token = 0;

const begin = (key: string, value: boolean): number => {
  counts.set(key, (counts.get(key) ?? 0) + 1);
  const mine = ++token;
  latest.set(key, mine);
  overlay({ ...overlay(), [key]: value });
  return mine;
};
const settle = (key: string, force: boolean) => {
  const n = (counts.get(key) ?? 1) - 1;
  counts.set(key, n);
  if (n <= 0 || force) {
    const next = { ...overlay() };
    delete next[key];
    overlay(next);
  }
};

const reload = action(async () => {
  const mine = ++fetchSeq;
  try {
    const answer = await fetchTickets();
    batch(() => {
      if (mine > applied) {
        applied = mine;
        server(answer);
        status('ready');
      }
      const done = waiting.filter((w) => w.seq <= mine);
      waiting = waiting.filter((w) => w.seq > mine);
      for (const w of done) settle(w.key, false);
    });
  } catch (e) {
    const message = (e as Error).message;
    if (server() === undefined) {
      status('error');
      statusError(message);
    } else {
      notice(`could not refresh: ${message}`);
    }
  }
});

export const load = () => {
  reload();
};
export const retryTickets = () => {
  status('loading');
  reload();
};
export const refresh = () => {
  notice('');
  reload();
};

export const toggleStar = action(async (id: number) => {
  notice('');
  const t = shown().find((x) => x.id === id);
  if (!t) return;
  const key = 's' + id;
  const mine = begin(key, !t.starred);
  try {
    await setStarred(id, !t.starred);
  } catch (e) {
    notice(`could not save star: ${(e as Error).message}`);
    settle(key, latest.get(key) === mine);
    return;
  }
  waiting.push({ key, seq: fetchSeq + 1 });
  reload();
});

const saveRead = action(async (id: number) => {
  const key = 'r' + id;
  const mine = begin(key, true);
  try {
    await markRead(id);
  } catch (e) {
    notice(`could not mark read: ${(e as Error).message}`);
    settle(key, latest.get(key) === mine);
    return;
  }
  waiting.push({ key, seq: fetchSeq + 1 });
  reload();
});

let msgToken = 0;
const loadMessages = action(async (id: number) => {
  const mine = ++msgToken;
  msgState({ status: 'loading', items: [], error: '' });
  try {
    const items = await fetchMessages(id);
    if (mine === msgToken) msgState({ status: 'ready', items, error: '' });
  } catch (e) {
    if (mine === msgToken) msgState({ status: 'error', items: [], error: (e as Error).message });
  }
});

export const retryMessages = () => {
  loadMessages(openId());
};

export const openTicket = (id: number) => {
  const t = shown().find((x) => x.id === id);
  batch(() => {
    view('ticket');
    openId(id);
    replies([]);
  });
  loadMessages(id);
  if (t && t.unread) saveRead(id);
};
export const goInbox = () => view('inbox');
export const goStarred = () => view('starred');

effect(() => {
  if (view() !== 'ticket') return;
  const id = openId();
  const close = watchReplies(id, (reply) => {
    if (openId() === id && view() === 'ticket') replies([...replies(), reply]);
  });
  onCleanup(close);
});
