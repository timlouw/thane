import { action, computed, signal } from 'thane';
import { archiveOrder, fetchOrders } from '../api.js';

export type Answer = { rows: { id: number; customer: string; amount: number }[]; total: number };

export const page = signal(1);
export const search = signal('');
export const cache = signal<Record<string, Answer>>({});
export const failures = signal<Record<string, string>>({});
export const reading = signal<Record<string, boolean>>({});
export const archived = signal<number[]>([]);
export const notice = signal('');

const seqs: Record<string, number> = {};
let generation = 0;

const keyOf = (p: number, s: string): string => `${p}\u0000${s}`;
export const key = computed(() => keyOf(page(), search()));
export const entry = computed(() => cache()[key()]);
export const failure = computed(() => failures()[key()]);
export const busy = computed(() => reading()[key()] === true);
export const rows = computed(() => (entry()?.rows ?? []).filter((row) => !archived().includes(row.id)));
export const pages = computed(() => Math.max(1, Math.ceil((entry()?.total ?? 0) / 5)));

export const load = action(async (p: number, s: string) => {
  const k = keyOf(p, s);
  const mine = (seqs[k] = (seqs[k] ?? 0) + 1);
  const gen = generation;
  const { [k]: _gone, ...restFailures } = failures();
  failures(restFailures);
  reading({ ...reading(), [k]: true });
  try {
    const answer = await fetchOrders(p, s);
    if (gen !== generation || seqs[k] !== mine) return;
    cache({ ...cache(), [k]: answer });
    reading({ ...reading(), [k]: false });
  } catch (error) {
    if (gen !== generation || seqs[k] !== mine) return;
    failures({ ...failures(), [k]: error instanceof Error ? error.message : String(error) });
    reading({ ...reading(), [k]: false });
  }
});

export const show = (p: number, s: string): void => {
  page(p);
  search(s);
  void load(p, s);
};

export const refresh = (): void => {
  generation += 1;
  cache({});
  failures({});
  reading({});
  notice('');
  void load(page(), search());
};

export const archive = action(async (id: number) => {
  notice('');
  archived([...archived(), id]);
  try {
    await archiveOrder(id);
  } catch (error) {
    archived(archived().filter((other) => other !== id));
    notice(`could not archive #${id}: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  void load(page(), search());
});
