import { action, computed, signal } from 'thane';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';

type Ticket = { id: number; subject: string; unread: boolean; starred: boolean };
type Entry = { k: string; author: string; text: string; line: string };
type Hold = { value: boolean; holds: number };

const text = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const view = signal<'inbox' | 'starred' | 'ticket'>('inbox');
export const filter = signal('');
export const notice = signal('');

const server = signal<Ticket[]>([]);
export const status = signal<'loading' | 'error' | 'ok'>('loading');
export const loadError = signal('');
const starOv = signal<Record<number, Hold>>({});
const readOv = signal<Record<number, number>>({});

export const tickets = computed(() =>
  server().map((t) => {
    const unread = readOv()[t.id] ? false : t.unread;
    const starred = starOv()[t.id]?.value ?? t.starred;
    const marks = unread && starred ? ' (unread, starred)' : unread ? ' (unread)' : starred ? ' (starred)' : '';
    return { id: t.id, subject: t.subject, unread, starred, line: t.subject + marks, label: starred ? 'unstar' : 'star' };
  }),
);
export const unreadCount = computed(() => tickets().filter((t) => t.unread).length);
export const starredCount = computed(() => tickets().filter((t) => t.starred).length);
export const inboxRows = computed(() => tickets().filter((t) => t.subject.toLowerCase().includes(filter().toLowerCase())));
export const starredRows = computed(() => tickets().filter((t) => t.starred));

export const openId = signal(0);
export const current = computed(() => tickets().find((t) => t.id === openId()) ?? null);
export const nextId = computed(() => {
  const list = tickets();
  const at = list.findIndex((t) => t.id === openId());
  return at >= 0 && at + 1 < list.length ? list[at + 1]!.id : 0;
});

// fetching tickets
let seq = 0;
let applied = 0;
const waiting: { kind: 'star' | 'read'; id: number; seq: number }[] = [];

const dropHold = (kind: 'star' | 'read', id: number) => {
  if (kind === 'star') {
    const next = { ...starOv() };
    const h = next[id];
    if (h) {
      if (h.holds <= 1) delete next[id];
      else next[id] = { value: h.value, holds: h.holds - 1 };
    }
    starOv(next);
  } else {
    const next = { ...readOv() };
    const n = next[id] ?? 0;
    if (n <= 1) delete next[id];
    else next[id] = n - 1;
    readOv(next);
  }
};

const release = (s: number) => {
  for (let i = waiting.length - 1; i >= 0; i--) {
    const w = waiting[i]!;
    if (w.seq <= s) {
      waiting.splice(i, 1);
      dropHold(w.kind, w.id);
    }
  }
};

const runFetch = action(async (s: number) => {
  try {
    const list = await fetchTickets();
    if (s > applied) {
      applied = s;
      server(list);
      status('ok');
    }
  } catch (e) {
    if (status() === 'ok') notice(`could not refresh: ${text(e)}`);
    else if (s === seq) {
      loadError(text(e));
      status('error');
    }
  }
  release(s);
});

const fetchAgain = (): number => {
  const s = ++seq;
  runFetch(s);
  return s;
};

export const load = () => {
  status('loading');
  fetchAgain();
};
export const refresh = () => {
  notice('');
  if (status() !== 'ok') status('loading');
  fetchAgain();
};

// saves
const saveStar = action(async (id: number, next: boolean) => {
  try {
    await setStarred(id, next);
  } catch (e) {
    dropHold('star', id);
    notice(`could not save star: ${text(e)}`);
    return;
  }
  waiting.push({ kind: 'star', id, seq: fetchAgain() });
});

const saveRead = action(async (id: number) => {
  try {
    await markRead(id);
  } catch (e) {
    dropHold('read', id);
    notice(`could not mark read: ${text(e)}`);
    return;
  }
  waiting.push({ kind: 'read', id, seq: fetchAgain() });
});

export const toggleStar = (id: number) => {
  notice('');
  const t = tickets().find((x) => x.id === id);
  if (!t) return;
  const next = !t.starred;
  const old = starOv()[id];
  starOv({ ...starOv(), [id]: { value: next, holds: (old?.holds ?? 0) + 1 } });
  saveStar(id, next);
};

// the open ticket
let feedToken = 0;
let msgToken = 0;
let closeFeed: (() => void) | null = null;
export const msgStatus = signal<'loading' | 'error' | 'ok'>('loading');
export const msgError = signal('');
const messages = signal<Entry[]>([]);
const replies = signal<Entry[]>([]);
export const entries = computed(() => [...messages(), ...replies()]);

const loadMessages = action(async (id: number, token: number) => {
  try {
    const list = await fetchMessages(id);
    if (token === msgToken) {
      messages(list.map((m) => ({ k: `m${m.id}`, author: m.author, text: m.text, line: `${m.author}: ${m.text}` })));
      msgStatus('ok');
    }
  } catch (e) {
    if (token === msgToken) {
      msgError(text(e));
      msgStatus('error');
    }
  }
});

const closeAll = () => {
  feedToken++;
  msgToken++;
  if (closeFeed) closeFeed();
  closeFeed = null;
};

export const openTicket = (id: number) => {
  closeAll();
  const ft = feedToken;
  const mt = msgToken;
  openId(id);
  messages([]);
  replies([]);
  msgStatus('loading');
  view('ticket');
  let n = 0;
  closeFeed = watchReplies(id, (r) => {
    if (ft !== feedToken) return;
    n++;
    replies([...replies(), { k: `r${n}`, author: r.author, text: r.text, line: `${r.author}: ${r.text}` }]);
  });
  loadMessages(id, mt);
  const t = tickets().find((x) => x.id === id);
  if (t && t.unread) {
    readOv({ ...readOv(), [id]: (readOv()[id] ?? 0) + 1 });
    saveRead(id);
  }
};

export const retryMessages = () => {
  msgToken++;
  msgStatus('loading');
  loadMessages(openId(), msgToken);
};

export const show = (v: 'inbox' | 'starred') => {
  closeAll();
  openId(0);
  view(v);
};
