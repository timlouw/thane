import { archiveOrder, fetchOrders, type OrderPage } from './api.js';

/** What is known of one page of one search */
export type Entry = {
  /** the latest answer, kept until `refresh` */
  answer?: OrderPage;
  /** the number of the read that gave `answer` */
  answerRead: number;
  /** the number of the latest read asked */
  latestRead: number;
  /** the latest read is in the air */
  reading: boolean;
  /** why the latest read failed */
  error?: string;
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
  /** reads numbered up to this were asked before the last `refresh`: their answers are dropped */
  let dropped = 0;
  let started = false;
  const listeners = new Set<() => void>();

  function set(change: Partial<State>): void {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  function setEntry(key: string, entry: Entry): void {
    set({ entries: new Map(state.entries).set(key, entry) });
  }

  /** shows a page of a search and asks the server for it */
  function show(page: number, search: string): void {
    const key = keyOf(page, search);
    const read = ++reads;
    const before = state.entries.get(key);
    const entry: Entry = {
      answer: before?.answer,
      answerRead: before?.answerRead ?? 0,
      latestRead: read,
      reading: true,
    };
    set({ page, search, entries: new Map(state.entries).set(key, entry) });

    fetchOrders(page, search).then(
      (answer) => {
        const now = state.entries.get(key);
        // an answer overtaken by that of a later read is out of date
        if (read <= dropped || !now || read < now.answerRead) return;
        const latest = read === now.latestRead;
        setEntry(key, {
          ...now,
          answer,
          answerRead: read,
          reading: latest ? false : now.reading,
          error: latest ? undefined : now.error,
        });
      },
      (error: unknown) => {
        const now = state.entries.get(key);
        if (read <= dropped || !now || read !== now.latestRead) return;
        setEntry(key, { ...now, reading: false, error: messageOf(error) });
      },
    );
  }

  const reread = (): void => show(state.page, state.search);

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: (): State => state,
    start(): void {
      if (started) return;
      started = true;
      reread();
    },
    search: (text: string): void => show(1, text),
    prev: (): void => show(state.page - 1, state.search),
    next: (): void => show(state.page + 1, state.search),
    retry: reread,
    refresh(): void {
      dropped = reads;
      set({ entries: new Map(), notice: '' });
      reread();
    },
    archive(id: number): void {
      set({ archived: new Set(state.archived).add(id), notice: '' });
      archiveOrder(id).then(
        () => reread(),
        (error: unknown) => {
          const archived = new Set(state.archived);
          archived.delete(id);
          set({ archived, notice: `could not archive #${id}: ${messageOf(error)}` });
        },
      );
    },
  };
}
