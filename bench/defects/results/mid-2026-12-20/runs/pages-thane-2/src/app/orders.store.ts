import { action, batch, computed, effect, signal, untrack } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';

type Order = { id: number; customer: string; amount: number };
type OrderPage = { rows: Order[]; total: number };

export const page = signal(1);
export const search = signal('');
const cache = signal<Map<string, OrderPage>>(new Map());
const pending = signal<Set<string>>(new Set());
const failures = signal<Map<string, string>>(new Map());
const hidden = signal<Set<number>>(new Set());
export const notice = signal('');

const keyOf = (n: number, text: string): string => `${n}\u0000${text}`;
const current = computed(() => keyOf(page(), search()));
const latest = new Map<string, number>();
let generation = 0;
let sequence = 0;

const withKey = <T>(source: Map<string, T>, key: string, value: T | undefined): Map<string, T> => {
  const next = new Map(source);
  if (value === undefined) next.delete(key);
  else next.set(key, value);
  return next;
};
const setPending = (key: string, on: boolean): void => {
  const next = new Set(pending());
  if (on) next.add(key);
  else next.delete(key);
  pending(next);
};

const read = (n: number, text: string): void => {
  const key = keyOf(n, text);
  const mine = ++sequence;
  const gen = generation;
  latest.set(key, mine);
  batch(() => {
    setPending(key, true);
    failures(withKey(failures(), key, undefined));
  });
  const done = (): boolean => {
    if (latest.get(key) !== mine || gen !== generation) return false;
    latest.delete(key);
    return true;
  };
  fetchOrders(n, text).then(
    (answer) => {
      if (!done()) return;
      batch(() => {
        cache(withKey(cache(), key, answer));
        setPending(key, false);
      });
    },
    (error: unknown) => {
      if (!done()) return;
      batch(() => {
        failures(withKey(failures(), key, error instanceof Error ? error.message : String(error)));
        setPending(key, false);
      });
    },
  );
};

effect(() => {
  const n = page();
  const text = search();
  untrack(() => read(n, text));
});

export const retry = (): void => read(untrack(page), untrack(search));
export const refresh = (): void => {
  generation++;
  latest.clear();
  batch(() => {
    cache(new Map());
    pending(new Set());
    failures(new Map());
    notice('');
  });
  read(untrack(page), untrack(search));
};
export const prev = (): void => {
  page(Math.max(1, page() - 1));
};
export const next = (): void => {
  page(page() + 1);
};

export const answer = computed(() => cache().get(current()));
export const shownRows = computed(() => (answer()?.rows ?? []).filter((order) => !hidden().has(order.id)));
export const failure = computed(() => failures().get(current()));
export const reading = computed(() => pending().has(current()));
export const pages = computed(() => Math.max(1, Math.ceil((answer()?.total ?? 0) / 5)));
export const hasAnswer = computed(() => answer() !== undefined);
export const hasNext = computed(() => hasAnswer() && page() < pages());

export const archive = action(async (id: number) => {
  const withId = (set: Set<number>, on: boolean): Set<number> => {
    const copy = new Set(set);
    if (on) copy.add(id);
    else copy.delete(id);
    return copy;
  };
  batch(() => {
    notice('');
    hidden(withId(hidden(), true));
  });
  try {
    await archiveOrder(id);
  } catch (error) {
    batch(() => {
      hidden(withId(hidden(), false));
      notice(`could not archive #${id}: ${error instanceof Error ? error.message : String(error)}`);
    });
    return;
  }
  read(untrack(page), untrack(search));
});
