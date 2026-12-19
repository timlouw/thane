import { batch, computed, signal } from 'thane';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';

export type Ticket = { id: number; subject: string; unread: boolean; starred: boolean };
export type Message = { id: number; author: string; text: string };
export type View = 'inbox' | 'starred' | 'ticket';
type Mark = { starred?: boolean; unread?: boolean };

const server = signal<Ticket[] | undefined>(undefined);
const marks = signal<Record<number, Mark>>({});
const failure = signal<{ message: string } | undefined>(undefined);
const noticeText = signal('');
export const notice = noticeText;
export const tickersError = failure;
export const filter = signal('');
export const view = signal<View>('inbox');
export const openId = signal<number | undefined>(undefined);

export const tickets = computed<Ticket[] | undefined>(() => {
  const list = server();
  if (list === undefined) return undefined;
  const m = marks();
  return list.map((t) => {
    const o = m[t.id];
    return o === undefined ? t : { ...t, starred: o.starred ?? t.starred, unread: o.unread ?? t.unread };
  });
});
export const loadingTickets = computed(() => tickets() === undefined && failure() === undefined);
export const unreadCount = computed(() => (tickets() ?? []).filter((t) => t.unread).length);
export const starredCount = computed(() => (tickets() ?? []).filter((t) => t.starred).length);
export const inboxRows = computed(() => {
  const f = filter().toLowerCase();
  return (tickets() ?? []).filter((t) => t.subject.toLowerCase().includes(f));
});
export const starredRows = computed(() => (tickets() ?? []).filter((t) => t.starred));
export const current = computed(() => (tickets() ?? []).find((t) => t.id === openId()));
export const nextTicket = computed(() => {
  const list = tickets() ?? [];
  const i = list.findIndex((t) => t.id === openId());
  return i >= 0 && i + 1 < list.length ? list[i + 1] : undefined;
});

export const label = (t: Ticket): string =>
  t.subject + (t.unread && t.starred ? ' (unread, starred)' : t.unread ? ' (unread)' : t.starred ? ' (starred)' : '');

// ---- tickets
let issued = 0;
let applied = 0;
const pending: Record<string, number> = {};

const applyTickets = (n: number, list: Ticket[]) => {
  if (n > applied) {
    applied = n;
    server(list);
  }
  failure(undefined);
};
const setMark = (id: number, patch: Mark) => marks({ ...marks(), [id]: { ...marks()[id], ...patch } });
const clearMark = (id: number, field: 'starred' | 'unread') => {
  const rest = { ...marks()[id] };
  delete rest[field];
  const next = { ...marks() };
  if (Object.keys(rest).length === 0) delete next[id];
  else next[id] = rest;
  marks(next);
};
const begin = (id: number, field: 'starred' | 'unread') => {
  const k = `${id}:${field}`;
  pending[k] = (pending[k] ?? 0) + 1;
};
const settle = (id: number, field: 'starred' | 'unread') => {
  const k = `${id}:${field}`;
  pending[k] = (pending[k] ?? 1) - 1;
  if (pending[k] === 0) clearMark(id, field);
};

type Why = 'first' | 'refresh' | 'save';
const request = (why: Why, done?: () => void) => {
  issued += 1;
  const n = issued;
  fetchTickets().then(
    (list) =>
      batch(() => {
        applyTickets(n, list);
        done?.();
      }),
    (e: unknown) =>
      batch(() => {
        const message = e instanceof Error ? e.message : String(e);
        if (server() === undefined && why !== 'save') failure({ message });
        else noticeText(`could not refresh: ${message}`);
        done?.();
      }),
  );
};

export const loadTickets = () => request('first');
export const retryTickets = () => {
  failure(undefined);
  request('first');
};
export const refresh = () => {
  noticeText('');
  if (server() === undefined) failure(undefined);
  request('refresh');
};

const saveFail = (what: string, e: unknown) => noticeText(`${what}: ${e instanceof Error ? e.message : String(e)}`);

export const toggleStar = (id: number) => {
  noticeText('');
  const t = (tickets() ?? []).find((x) => x.id === id);
  if (t === undefined) return;
  const value = !t.starred;
  setMark(id, { starred: value });
  begin(id, 'starred');
  setStarred(id, value).then(
    () => request('save', () => settle(id, 'starred')),
    (e: unknown) =>
      batch(() => {
        saveFail('could not save star', e);
        settle(id, 'starred');
      }),
  );
};

// ---- ticket view
const replies = signal<Message[]>([]);
export const messages = computed(async () => {
  const id = openId();
  if (id === undefined) return [] as Message[];
  return fetchMessages(id);
});
export const allMessages = computed(() => [...(messages() ?? []), ...replies()].map((m, k) => ({ ...m, k })));
let token = 0;
let closeFeed: (() => void) | undefined;

const stopFeed = () => {
  if (closeFeed) closeFeed();
  closeFeed = undefined;
};
export const retryMessages = () => messages.reload();

export const openTicket = (id: number) => {
  stopFeed();
  token += 1;
  const t = token;
  const wasUnread = (tickets() ?? []).find((x) => x.id === id)?.unread === true;
  batch(() => {
    replies([]);
    openId(id);
    view('ticket');
    if (wasUnread) {
      setMark(id, { unread: false });
      begin(id, 'unread');
    }
  });
  closeFeed = watchReplies(id, (r) => {
    if (t === token) replies([...replies(), r]);
  });
  if (wasUnread) {
    markRead(id).then(
      () => request('save', () => settle(id, 'unread')),
      (e: unknown) =>
        batch(() => {
          saveFail('could not mark read', e);
          settle(id, 'unread');
        }),
    );
  }
};

export const showTab = (v: 'inbox' | 'starred') => {
  stopFeed();
  token += 1;
  batch(() => {
    openId(undefined);
    view(v);
  });
};
