// The state of the desk's tickets, as one reducer. What the server last said (`server`) is kept apart from what the
// user chose: a star or a read mark the user set shows over the server's until every save of it has answered and
// the tickets read after the last of them have arrived, so no answer in between can replace it.
import type { Ticket } from './api.js';

export type Mark = 'starred' | 'unread';

type Chosen = {
  value: boolean;
  /** saves of this mark that have not answered */
  inAir: number;
  /** the value of the last save the server accepted, when there is one */
  accepted: boolean | null;
  /** the read that must arrive before the server's value shows again */
  awaits: number | null;
};

export type State = {
  first: 'loading' | 'failed' | 'done';
  firstMessage: string;
  server: Ticket[];
  chosen: Record<Mark, Record<number, Chosen>>;
  /** the message of the last failure, until the next star or refresh */
  notice: string;
  /** the newest read that has been shown */
  shownRead: number;
};

export type Event =
  | { type: 'read'; read: number; tickets: Ticket[] }
  | { type: 'readFailed'; message: string; first: boolean }
  | { type: 'retry' }
  | { type: 'refresh' }
  | { type: 'change'; mark: Mark; id: number; value: boolean }
  | { type: 'accepted'; mark: Mark; id: number; value: boolean; read: number }
  | { type: 'declined'; mark: Mark; id: number; message: string };

export const START: State = {
  first: 'loading',
  firstMessage: '',
  server: [],
  chosen: { starred: {}, unread: {} },
  notice: '',
  shownRead: 0,
};

const FAILED: Record<Mark, string> = { starred: 'could not save star', unread: 'could not mark read' };

/** The choices that still stand once the read `read` has arrived */
const standing = (marks: Record<number, Chosen>, read: number): Record<number, Chosen> => {
  const kept: Record<number, Chosen> = {};
  for (const [id, mark] of Object.entries(marks)) {
    const settled = mark.inAir === 0 && mark.awaits !== null && mark.awaits <= read;
    if (!settled) kept[Number(id)] = mark;
  }
  return kept;
};

export function reduce(state: State, event: Event): State {
  switch (event.type) {
    case 'read': {
      if (event.read <= state.shownRead) return state;
      const chosen = {
        starred: standing(state.chosen.starred, event.read),
        unread: standing(state.chosen.unread, event.read),
      };
      return { ...state, first: 'done', server: event.tickets, chosen, shownRead: event.read };
    }
    case 'readFailed':
      return event.first
        ? { ...state, first: 'failed', firstMessage: event.message }
        : { ...state, notice: `could not refresh: ${event.message}` };
    case 'retry':
      return { ...state, first: 'loading' };
    case 'refresh':
      return { ...state, notice: '' };
    case 'change': {
      const before = state.chosen[event.mark][event.id];
      const mark: Chosen = {
        value: event.value,
        inAir: (before?.inAir ?? 0) + 1,
        accepted: before?.accepted ?? null,
        awaits: before?.awaits ?? null,
      };
      return {
        ...state,
        notice: event.mark === 'starred' ? '' : state.notice,
        chosen: { ...state.chosen, [event.mark]: { ...state.chosen[event.mark], [event.id]: mark } },
      };
    }
    case 'accepted': {
      const before = state.chosen[event.mark][event.id];
      if (before === undefined) return state;
      const mark: Chosen = { ...before, inAir: before.inAir - 1, accepted: event.value, awaits: event.read };
      return { ...state, chosen: { ...state.chosen, [event.mark]: { ...state.chosen[event.mark], [event.id]: mark } } };
    }
    case 'declined': {
      const notice = `${FAILED[event.mark]}: ${event.message}`;
      const before = state.chosen[event.mark][event.id];
      if (before === undefined) return { ...state, notice };
      const marks = { ...state.chosen[event.mark] };
      if (before.inAir > 1) marks[event.id] = { ...before, inAir: before.inAir - 1 };
      else if (before.accepted !== null) marks[event.id] = { ...before, inAir: 0, value: before.accepted };
      else delete marks[event.id];
      return { ...state, notice, chosen: { ...state.chosen, [event.mark]: marks } };
    }
  }
}

/** The tickets as the page shows them: the server's, with the user's choices over them */
export const shownTickets = (state: State): Ticket[] =>
  state.server.map((ticket) => ({
    ...ticket,
    starred: state.chosen.starred[ticket.id]?.value ?? ticket.starred,
    unread: state.chosen.unread[ticket.id]?.value ?? ticket.unread,
  }));
