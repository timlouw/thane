import { createMemo, createSignal } from 'solid-js';
import { fetchTickets, markRead, setStarred } from './api.js';
import type { Ticket } from './api.js';

type Field = 'starred' | 'unread';

/** A star or a read mark the user chose, kept until the tickets read after its save arrive */
interface Save {
  seq: number;
  id: number;
  field: Field;
  value: boolean;
  status: 'pending' | 'accepted' | 'declined';
  /** once accepted: the number of the first read that includes it */
  readFrom: number;
  /** a read that includes it has arrived */
  covered: boolean;
}

interface State {
  /** the server's last answer; null before the first one */
  tickets: Ticket[] | null;
  loadError: string | null;
  saves: Save[];
}

const same = (a: Save, b: Save) => a.id === b.id && a.field === b.field;
const waiting = (s: Save) => s.status === 'pending' || (s.status === 'accepted' && !s.covered);

/** drops the saves of a ticket's mark once none of them is waiting for anything */
const prune = (saves: Save[]) => saves.filter((s) => saves.some((o) => same(s, o) && waiting(o)));

function shown(saves: Save[], ticket: Ticket, field: Field): boolean {
  const mine = saves.filter((s) => s.id === ticket.id && s.field === field);
  const latest = mine[mine.length - 1];
  if (latest && latest.status !== 'declined') return latest.value;
  // The latest choice was declined: an earlier accepted one the tickets do not include yet still holds.
  const accepted = mine.filter((s) => s.status === 'accepted' && !s.covered).pop();
  return accepted ? accepted.value : ticket[field];
}

export function createDesk() {
  const [state, setState] = createSignal<State>({ tickets: null, loadError: null, saves: [] });
  const [notice, setNotice] = createSignal('');
  let reads = 0;
  let applied = 0;
  let saveCount = 0;

  /** asks for the tickets; `first` is the load on opening the page, or a retry of it */
  function read(first: boolean): number {
    const n = ++reads;
    fetchTickets().then(
      (tickets) => {
        if (n < applied) return;
        applied = n;
        setState((s) => ({
          tickets,
          loadError: null,
          saves: prune(
            s.saves.map((save) =>
              save.status === 'accepted' && save.readFrom <= n ? { ...save, covered: true } : save,
            ),
          ),
        }));
      },
      (error: Error) => {
        if (first) setState((s) => (s.tickets ? s : { ...s, loadError: error.message }));
        else setNotice(`could not refresh: ${error.message}`);
      },
    );
    return n;
  }

  function save(id: number, field: Field, value: boolean): void {
    const seq = ++saveCount;
    const added: Save = { seq, id, field, value, status: 'pending', readFrom: 0, covered: false };
    setState((s) => ({ ...s, saves: [...s.saves, added] }));
    const settle = (change: Partial<Save>) =>
      setState((s) => ({
        ...s,
        saves: prune(s.saves.map((o) => (o.seq === seq ? { ...o, ...change } : o))),
      }));
    const request: Promise<unknown> = field === 'starred' ? setStarred(id, value) : markRead(id);
    request.then(
      () => settle({ status: 'accepted', readFrom: read(false) }),
      (error: Error) => {
        settle({ status: 'declined' });
        setNotice(`could not ${field === 'starred' ? 'save star' : 'mark read'}: ${error.message}`);
      },
    );
  }

  /** the tickets as the page shows them, in the order of the server's answer */
  const tickets = createMemo<Ticket[]>(() => {
    const { tickets: server, saves } = state();
    return (server ?? []).map((t) => ({
      ...t,
      starred: shown(saves, t, 'starred'),
      unread: shown(saves, t, 'unread'),
    }));
  });

  read(true);

  return {
    tickets,
    notice,
    loaded: () => state().tickets !== null,
    loadError: () => state().loadError,
    retry() {
      setState((s) => ({ ...s, loadError: null }));
      read(true);
    },
    refresh() {
      setNotice('');
      read(false);
    },
    toggleStar(ticket: Ticket) {
      setNotice('');
      save(ticket.id, 'starred', !ticket.starred);
    },
    opening(ticket: Ticket) {
      if (ticket.unread) save(ticket.id, 'unread', false);
    },
  };
}

export type Desk = ReturnType<typeof createDesk>;
