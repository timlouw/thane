import { action, computed, signal } from 'thane';
import { fetchTickets, markRead, setStarred } from '../api.js';
import type { Ticket } from '../api.js';

type Mark = { value: boolean; saves: number; clearAt: number | undefined };

const base = signal<Ticket[] | undefined>(undefined);
const marks = signal<Record<string, Mark>>({});
export const status = signal<'loading' | 'error' | 'ready'>('loading');
export const loadError = signal('');
export const notice = signal('');
export const view = signal<'inbox' | 'starred' | 'ticket'>('inbox');
export const openId = signal<number | undefined>(undefined);
export const filter = signal('');

export const tickets = computed(() =>
  (base() ?? []).map((t) => {
    const s = marks()['starred:' + t.id];
    const u = marks()['unread:' + t.id];
    return { ...t, starred: s ? s.value : t.starred, unread: u ? u.value : t.unread };
  }),
);
export const unreadCount = computed(() => tickets().filter((t) => t.unread).length);
export const starredCount = computed(() => tickets().filter((t) => t.starred).length);
export const starredTickets = computed(() => tickets().filter((t) => t.starred));
export const filtered = computed(() => {
  const text = filter().toLowerCase();
  return tickets().filter((t) => t.subject.toLowerCase().includes(text));
});
export const current = computed(() => tickets().find((t) => t.id === openId()));
export const nextTicket = computed(() => {
  const list = tickets();
  const at = list.findIndex((t) => t.id === openId());
  return at >= 0 ? list[at + 1] : undefined;
});

export const label = (t: { subject: string; unread: boolean; starred: boolean }): string => {
  const parts = [t.unread ? 'unread' : '', t.starred ? 'starred' : ''].filter((p) => p !== '');
  return parts.length > 0 ? `${t.subject} (${parts.join(', ')})` : t.subject;
};

let issued = 0;
let applied = 0;

const run = action(async (seq: number) => {
  try {
    const list = await fetchTickets();
    if (seq <= applied) return;
    applied = seq;
    base(list);
    status('ready');
    const next: Record<string, Mark> = {};
    for (const [k, m] of Object.entries(marks())) {
      if (!(m.saves === 0 && m.clearAt !== undefined && m.clearAt <= seq)) next[k] = m;
    }
    marks(next);
  } catch (e) {
    const message = (e as Error).message;
    if (base() === undefined) {
      if (seq === issued) {
        loadError(message);
        status('error');
      }
    } else {
      notice(`could not refresh: ${message}`);
    }
  }
});

export const load = (): number => {
  const seq = ++issued;
  if (base() === undefined) status('loading');
  run(seq);
  return seq;
};

const choose = (k: string, value: boolean) => {
  const cur = marks()[k];
  marks({ ...marks(), [k]: { value, saves: (cur ? cur.saves : 0) + 1, clearAt: undefined } });
};

const settle = (k: string, accepted: boolean) => {
  const cur = marks()[k];
  if (!cur) return;
  const saves = cur.saves - 1;
  if (accepted) {
    const seq = load();
    marks({ ...marks(), [k]: { ...cur, saves, clearAt: seq } });
  } else if (saves === 0) {
    const next = { ...marks() };
    delete next[k];
    marks(next);
  } else {
    marks({ ...marks(), [k]: { ...cur, saves } });
  }
};

const saveStar = action(async (id: number, value: boolean) => {
  const k = 'starred:' + id;
  try {
    await setStarred(id, value);
    settle(k, true);
  } catch (e) {
    notice(`could not save star: ${(e as Error).message}`);
    settle(k, false);
  }
});

const saveRead = action(async (id: number) => {
  const k = 'unread:' + id;
  try {
    await markRead(id);
    settle(k, true);
  } catch (e) {
    notice(`could not mark read: ${(e as Error).message}`);
    settle(k, false);
  }
});

export const toggleStar = (id: number) => {
  notice('');
  const t = tickets().find((x) => x.id === id);
  if (!t) return;
  const value = !t.starred;
  choose('starred:' + id, value);
  saveStar(id, value);
};

export const openTicket = (id: number) => {
  const t = tickets().find((x) => x.id === id);
  view('ticket');
  openId(id);
  if (t && t.unread) {
    choose('unread:' + id, false);
    saveRead(id);
  }
};

export const refresh = () => {
  notice('');
  load();
};

load();
