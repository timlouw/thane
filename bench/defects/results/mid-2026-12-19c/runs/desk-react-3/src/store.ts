import { fetchTickets, markRead, setStarred } from './api.js';
import type { Ticket } from './api.js';

type Field = 'starred' | 'unread';
type Choice = { v: boolean; saves: number; wait: number | null };
type Overlay = Partial<Record<Field, Choice>>;

export type Snap = {
  tickets: Ticket[] | null;
  status: 'loading' | 'ready' | 'error';
  error: string;
  notice: string;
};

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class Store {
  private server: Ticket[] | null = null;
  private overlay: Record<number, Overlay> = {};
  private status: Snap['status'] = 'loading';
  private error = '';
  private notice = '';
  private seq = 0;
  private applied = 0;
  private started = false;
  private listeners = new Set<() => void>();
  snap: Snap = { tickets: null, status: 'loading', error: '', notice: '' };

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getSnap = () => this.snap;

  private emit() {
    let tickets: Ticket[] | null = null;
    if (this.server) {
      tickets = this.server.map((t) => {
        const o = this.overlay[t.id];
        if (!o) return t;
        return {
          ...t,
          starred: o.starred ? o.starred.v : t.starred,
          unread: o.unread ? o.unread.v : t.unread,
        };
      });
    }
    this.snap = { tickets, status: this.status, error: this.error, notice: this.notice };
    this.listeners.forEach((l) => l());
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.load();
  }

  retry() {
    this.status = 'loading';
    this.emit();
    this.load();
  }

  refresh() {
    this.notice = '';
    this.load();
    this.emit();
  }

  private load(): number {
    const seq = ++this.seq;
    fetchTickets().then(
      (data) => {
        if (seq < this.applied) return;
        this.applied = seq;
        this.server = data;
        this.status = 'ready';
        this.error = '';
        for (const id of Object.keys(this.overlay)) {
          const o = this.overlay[Number(id)]!;
          for (const f of ['starred', 'unread'] as Field[]) {
            const c = o[f];
            if (c && c.saves === 0 && c.wait !== null && c.wait <= seq) delete o[f];
          }
        }
        this.emit();
      },
      (e: unknown) => {
        if (this.server === null) {
          this.status = 'error';
          this.error = msg(e);
        } else {
          this.notice = `could not refresh: ${msg(e)}`;
        }
        this.emit();
      },
    );
    return seq;
  }

  private save(id: number, field: Field, v: boolean, call: Promise<unknown>, label: string) {
    const o = (this.overlay[id] ??= {});
    const c: Choice = o[field] ?? { v, saves: 0, wait: null };
    c.v = v;
    c.saves++;
    c.wait = null;
    o[field] = c;
    const settle = () => {
      c.saves--;
    };
    call.then(
      () => {
        settle();
        c.wait = this.load();
        this.emit();
      },
      (e: unknown) => {
        settle();
        if (c.saves === 0 && this.overlay[id]?.[field] === c) delete this.overlay[id]![field];
        this.notice = `${label}: ${msg(e)}`;
        this.emit();
      },
    );
    this.emit();
  }

  toggleStar(id: number) {
    const t = this.snap.tickets?.find((x) => x.id === id);
    if (!t) return;
    this.notice = '';
    const v = !t.starred;
    this.save(id, 'starred', v, setStarred(id, v), 'could not save star');
  }

  open(id: number) {
    const t = this.snap.tickets?.find((x) => x.id === id);
    if (!t || !t.unread) return;
    this.save(id, 'unread', false, markRead(id), 'could not mark read');
  }
}
