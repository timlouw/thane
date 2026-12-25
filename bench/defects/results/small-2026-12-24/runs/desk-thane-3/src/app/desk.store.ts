import { action, computed, signal, untrack } from 'thane';
import { fetchTickets, markRead, setStarred, type Ticket } from '../api.js';

export type View = 'inbox' | 'starred' | 'ticket';
type Field = 'starred' | 'unread';
/** A star or read mark the user chose. It shows until a read of the tickets made after its save has arrived. */
type Choice = { id: number; field: Field; value: boolean; seq: number; confirm?: number };
/** The answer of a read of the tickets: `n` is the request it answers */
type Answer = { n: number; list: Ticket[] } | { n: number; failed: string };

export const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Each change of this counter asks the tickets again */
export const request = signal(0);
export const tickets = computed(async (): Promise<Answer> => {
  const n = request();
  try {
    return { n, list: await fetchTickets() };
  } catch (error) {
    return { n, failed: message(error) };
  }
});

/** The last list the server gave */
export const base = signal<Ticket[] | undefined>(undefined);
export const firstError = signal<string | undefined>(undefined);
export const notice = signal('');
export const choices = signal<Choice[]>([]);
export const view = signal<View>('inbox');
export const openId = signal(0);
export const query = signal('');

let made = 0;

/** Takes the answer of a read of the tickets (called from an effect) */
export function applyAnswer(answer: Answer | undefined): void {
  if (answer === undefined) return;
  untrack(() => {
    if ('list' in answer) {
      base(answer.list);
      firstError(undefined);
      choices(choices().filter((c) => c.confirm === undefined || answer.n < c.confirm));
    } else if (base() === undefined) {
      firstError(answer.failed);
    } else {
      notice(`could not refresh: ${answer.failed}`);
    }
  });
}

/** What a ticket shows for a field: the latest choice the user made, else what the server last gave */
const pick = (id: number, field: Field, server: boolean): boolean => {
  const mine = choices().filter((c) => c.id === id && c.field === field);
  const last = mine[mine.length - 1];
  return last ? last.value : server;
};

export const shown = computed(() =>
  (base() ?? []).map((t) => ({
    ...t,
    starred: pick(t.id, 'starred', t.starred),
    unread: pick(t.id, 'unread', t.unread),
  })),
);
export const loaded = computed(() => base() !== undefined);
export const unreadCount = computed(() => shown().filter((t) => t.unread).length);
export const starredCount = computed(() => shown().filter((t) => t.starred).length);
export const inboxRows = computed(() => {
  const text = query().toLowerCase();
  return shown().filter((t) => t.subject.toLowerCase().includes(text));
});
export const starredRows = computed(() => shown().filter((t) => t.starred));

export const label = (t: Ticket): string => {
  const marks = [...(t.unread ? ['unread'] : []), ...(t.starred ? ['starred'] : [])];
  return marks.length > 0 ? `${t.subject} (${marks.join(', ')})` : t.subject;
};

const withdraw = (seq: number): void => {
  choices(choices().filter((c) => c.seq !== seq));
};

export const setStar = action(async (id: number, starred: boolean) => {
  const seq = ++made;
  choices([...choices(), { id, field: 'starred', value: starred, seq }]);
  try {
    await setStarred(id, starred);
  } catch (error) {
    withdraw(seq);
    notice(`could not save star: ${message(error)}`);
    return;
  }
  const n = request() + 1;
  choices(choices().map((c) => (c.seq === seq ? { ...c, confirm: n } : c)));
  request(n);
});

export const markSeen = action(async (id: number) => {
  const seq = ++made;
  choices([...choices(), { id, field: 'unread', value: false, seq }]);
  try {
    await markRead(id);
  } catch (error) {
    withdraw(seq);
    notice(`could not mark read: ${message(error)}`);
    return;
  }
  const n = request() + 1;
  choices(choices().map((c) => (c.seq === seq ? { ...c, confirm: n } : c)));
  request(n);
});

export const toggleStar = (id: number): void => {
  notice('');
  const ticket = shown().find((t) => t.id === id);
  if (ticket) setStar(id, !ticket.starred);
};

export const openTicket = (id: number): void => {
  openId(id);
  view('ticket');
  const ticket = shown().find((t) => t.id === id);
  if (ticket?.unread) markSeen(id);
};

export const show = (next: View): void => {
  view(next);
};

const reload = (): void => {
  firstError(undefined);
  request(request() + 1);
};
export const refresh = (): void => {
  notice('');
  reload();
};
export const retry = (): void => reload();
