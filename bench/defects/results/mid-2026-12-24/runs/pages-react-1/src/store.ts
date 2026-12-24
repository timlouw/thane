import { archiveOrder, fetchOrders, type OrderPage } from './api.js';

/** The latest read of a page: in the air, or failed with a message. A page whose latest read succeeded has neither. */
export type Read = { seq: number; pending: boolean; error: string | null };

export type State = {
  page: number;
  search: string;
  /** the latest answer of each page and search */
  kept: ReadonlyMap<string, { seq: number; answer: OrderPage }>;
  reads: ReadonlyMap<string, Read>;
  /** orders whose archive is in the air or was accepted */
  archived: ReadonlySet<number>;
  notice: string;
};

export const keyOf = (page: number, search: string): string => JSON.stringify([page, search]);

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function createStore() {
  let state: State = {
    page: 1,
    search: '',
    kept: new Map(),
    reads: new Map(),
    archived: new Set(),
    notice: '',
  };
  const listeners = new Set<() => void>();
  let lastSeq = 0;
  /** reads asked up to this one were dropped by a refresh */
  let droppedSeq = 0;
  let started = false;

  const set = (change: Partial<State>) => {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  };

  const setRead = (key: string, read: Read) => new Map(state.reads).set(key, read);

  /** reads the page shown */
  const read = () => {
    const { page, search } = state;
    const key = keyOf(page, search);
    const seq = ++lastSeq;
    set({ reads: setRead(key, { seq, pending: true, error: null }) });
    fetchOrders(page, search).then(
      (answer) => {
        // An answer older than the one kept, or asked before a refresh, is of no use.
        if (seq <= droppedSeq || seq < (state.kept.get(key)?.seq ?? 0)) return;
        const kept = new Map(state.kept).set(key, { seq, answer });
        const latest = state.reads.get(key)?.seq === seq;
        set(latest ? { kept, reads: setRead(key, { seq, pending: false, error: null }) } : { kept });
      },
      (error: unknown) => {
        if (state.reads.get(key)?.seq !== seq) return;
        set({ reads: setRead(key, { seq, pending: false, error: messageOf(error) }) });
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
    /** the read of the page load; only the first call asks */
    start() {
      if (started) return;
      started = true;
      read();
    },
    search: (text: string) => show(1, text),
    prev: () => show(state.page - 1, state.search),
    next: () => show(state.page + 1, state.search),
    retry: read,
    refresh() {
      droppedSeq = lastSeq;
      set({ kept: new Map(), reads: new Map(), notice: '' });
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
