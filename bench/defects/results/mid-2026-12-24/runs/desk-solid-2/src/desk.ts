// The tickets as the page shows them: the server's last answer, under the user's unsettled choices.
import { createMemo, createSignal } from 'solid-js';
import { fetchTickets, markRead, setStarred, type Ticket } from './api.js';

type Field = 'starred' | 'unread';
type Change = { value: boolean } & (
  | { status: 'pending' | 'declined' }
  // accepted: the server's answer holds it from the read numbered `read` on
  | { status: 'accepted'; read: number }
);
/** every change of one mark of one ticket since it was last in step with the server, oldest first */
type Edit = { id: number; field: Field; changes: Change[] };

type State = {
  tickets: Ticket[] | null;
  /** why there are no tickets: set only while `tickets` is null */
  error: string | null;
  /** the number of the read `tickets` came from */
  applied: number;
  edits: Edit[];
  notice: string;
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function shownValue(edit: Edit, applied: number, server: boolean): boolean {
  const latest = edit.changes[edit.changes.length - 1];
  if (latest && latest.status !== 'declined') return latest.value;
  const unread = edit.changes.filter((c) => c.status === 'accepted' && c.read > applied);
  return unread[unread.length - 1]?.value ?? server;
}

function show(state: State): Ticket[] {
  return (state.tickets ?? []).map((ticket) => {
    const shown = { ...ticket };
    for (const edit of state.edits) {
      if (edit.id === ticket.id) shown[edit.field] = shownValue(edit, state.applied, ticket[edit.field]);
    }
    return shown;
  });
}

const unsettled = (edit: Edit, applied: number) =>
  edit.changes.some((c) => c.status === 'pending' || (c.status === 'accepted' && c.read > applied));

export function createDesk() {
  // `state` is always current; the signal is what the page reads, a flush later
  let state: State = { tickets: null, error: null, applied: 0, edits: [], notice: '' };
  const [view, setView] = createSignal<State>(state);
  const commit = (patch: Partial<State>) => {
    const next = { ...state, ...patch };
    state = { ...next, edits: next.edits.filter((edit) => unsettled(edit, next.applied)) };
    setView(state);
  };

  let asked = 0;
  let inAir = 0;

  /** asks for the tickets, and returns the number of this read */
  function read(): number {
    const number = ++asked;
    inAir++;
    fetchTickets().then(
      (tickets) => {
        inAir--;
        // an answer to an older question than the one shown is out of date
        if (number > state.applied) commit({ tickets, applied: number, error: null });
      },
      (error: unknown) => {
        inAir--;
        const message = messageOf(error);
        commit({
          notice: number === 1 ? state.notice : `could not refresh: ${message}`,
          error: state.tickets === null && inAir === 0 ? (state.error ?? message) : state.error,
        });
      },
    );
    return number;
  }

  function save(id: number, field: Field, value: boolean, send: () => Promise<unknown>, failure: string) {
    const change: Change = { value, status: 'pending' };
    const same = (edit: Edit) => edit.id === id && edit.field === field;
    const edit = state.edits.find(same) ?? { id, field, changes: [] };
    commit({ edits: [...state.edits.filter((e) => !same(e)), { id, field, changes: [...edit.changes, change] }] });

    let current: Change = change;
    const settle = (next: Change, patch: Partial<State> = {}) => {
      const edits = state.edits.map((e) => ({ ...e, changes: e.changes.map((c) => (c === current ? next : c)) }));
      current = next;
      commit({ ...patch, edits });
    };
    send().then(
      () => settle({ value, status: 'accepted', read: read() }),
      (error: unknown) => settle({ value, status: 'declined' }, { notice: `${failure}: ${messageOf(error)}` }),
    );
  }

  read();
  const tickets = createMemo(() => show(view()));

  return {
    tickets,
    loaded: () => view().tickets !== null,
    error: () => view().error,
    notice: () => view().notice,
    retry() {
      commit({ error: null });
      read();
    },
    refresh() {
      commit({ notice: '' });
      read();
    },
    toggleStar(id: number) {
      const ticket = show(state).find((t) => t.id === id);
      if (!ticket) return;
      const value = !ticket.starred;
      commit({ notice: '' });
      save(id, 'starred', value, () => setStarred(id, value), 'could not save star');
    },
    read(id: number) {
      if (!show(state).find((t) => t.id === id)?.unread) return;
      save(id, 'unread', false, () => markRead(id), 'could not mark read');
    },
  };
}

export type Desk = ReturnType<typeof createDesk>;
