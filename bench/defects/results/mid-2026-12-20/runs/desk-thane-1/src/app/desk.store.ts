import { action, computed, signal } from 'thane';
import { fetchMessages, fetchTickets, markRead, setStarred } from '../api.js';
import type { Message, Ticket } from '../api.js';

export type View = 'inbox' | 'starred' | 'ticket';

export const view = signal<View>('inbox');
export const filter = signal('');
export const notice = signal('');
export const openId = signal<number | undefined>(undefined);
export const openSeq = signal(0);
export const replies = signal<Message[]>([]);

export const tickets = computed(async () => await fetchTickets());

export const messages = computed(async () => {
  openSeq();
  const id = openId();
  if (id === undefined) return [] as Message[];
  return await fetchMessages(id);
});

export const unreadCount = computed(() => (tickets() ?? []).filter((t) => t.unread).length);
export const starredCount = computed(() => (tickets() ?? []).filter((t) => t.starred).length);
export const filtered = computed(() => {
  const text = filter().toLowerCase();
  return (tickets() ?? []).filter((t) => t.subject.toLowerCase().includes(text));
});
export const starredRows = computed(() => (tickets() ?? []).filter((t) => t.starred));
export const current = computed(() => (tickets() ?? []).find((t) => t.id === openId()));
export const nextId = computed(() => {
  const all = tickets() ?? [];
  const at = all.findIndex((t) => t.id === openId());
  const next = at >= 0 ? all[at + 1] : undefined;
  return next?.id;
});

export const saveStar = action(async (id: number, starred: boolean) => {
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, starred } : row)), {
    key: `starred ${id}`,
  });
  await setStarred(id, starred);
});

export const saveRead = action(async (id: number) => {
  tickets.optimistic((rows) => rows.map((row) => (row.id === id ? { ...row, unread: false } : row)), {
    key: `unread ${id}`,
  });
  await markRead(id);
});

export const label = (t: Ticket): string => (t.unread ? (t.starred ? ' (unread, starred)' : ' (unread)') : t.starred ? ' (starred)' : '');

export const star = (t: Ticket): void => {
  notice('');
  saveStar(t.id, !t.starred);
};

export const open = (id: number): void => {
  const t = (tickets() ?? []).find((row) => row.id === id);
  openId(id);
  openSeq(openSeq() + 1);
  view('ticket');
  if (t?.unread) saveRead(id);
};

export const show = (next: 'inbox' | 'starred'): void => {
  openId(undefined);
  view(next);
};

export const refresh = (): void => {
  notice('');
  tickets.reload();
};
