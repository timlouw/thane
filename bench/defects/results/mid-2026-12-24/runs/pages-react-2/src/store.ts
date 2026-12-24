import { archiveOrder, fetchOrders, type OrderPage } from './api.js';

/** What is known of one page of one search. */
export type Entry = {
  /** the kept answer */
  answer: OrderPage | null;
  /** number of the read that gave the kept answer */
  answerRead: number;
  /** number of the latest read asked */
  latestRead: number;
  pending: boolean;
  /** message of the latest read, if it failed */
  error: string | null;
};

export type State = {
  page: number;
  search: string;
  entries: ReadonlyMap<string, Entry>;
  /** orders whose archive is in the air or was accepted */
  archived: ReadonlySet<number>;
  notice: string;
};

export const keyOf = (page: number, search: string): string => JSON.stringify([page, search]);

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function createStore() {
  let state: State = { page: 1, search: '', entries: new Map(), archived: new Set(), notice: '' };
  let reads = 0;
  /** reads numbered up to this one were asked before the last refresh, and their answers are dropped */
  let dropped = 0;
  let started = false;
  const listeners = new Set<() => void>();

  const set = (change: Partial<State>) => {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  };

  const setEntry = (key: string, entry: Entry) => {
    set({ entries: new Map(state.entries).set(key, entry) });
  };

  /** asks the server for the page shown */
  const read = () => {
    const { page, search } = state;
    const key = keyOf(page, search);
    const number = ++reads;
    const before = state.entries.get(key);
    setEntry(key, {
      answer: before?.answer ?? null,
      answerRead: before?.answerRead ?? 0,
      latestRead: number,
      pending: true,
      error: null,
    });
    fetchOrders(page, search).then(
      (answer) => {
        const entry = state.entries.get(key);
        if (number <= dropped || !entry || number < entry.answerRead) return;
        const latest = number === entry.latestRead;
        setEntry(key, { ...entry, answer, answerRead: number, pending: latest ? false : entry.pending });
      },
      (error: unknown) => {
        const entry = state.entries.get(key);
        if (number <= dropped || !entry || number !== entry.latestRead) return;
        setEntry(key, { ...entry, pending: false, error: messageOf(error) });
      },
    );
  };

  const show = (page: number, search: string) => {
    set({ page, search });
    read();
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,
    /** the first read, asked once however often the page's effect runs */
    start() {
      if (started) return;
      started = true;
      read();
    },
    search: (text: string) => show(1, text),
    previous: () => show(state.page - 1, state.search),
    next: () => show(state.page + 1, state.search),
    retry: read,
    refresh() {
      dropped = reads;
      set({ entries: new Map(), notice: '' });
      read();
    },
    archive(id: number) {
      set({ archived: new Set(state.archived).add(id), notice: '' });
      archiveOrder(id).then(
        () => read(),
        (error: unknown) => {
          const archived = new Set(state.archived);
          archived.delete(id);
          set({ archived, notice: `could not archive #${id}: ${messageOf(error)}` });
        },
      );
    },
  };
}
