import { Service, computed, signal } from '@angular/core';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';
import type { Message, Ticket } from '../api.js';

type Entry = { value: boolean; pending: number; accepted: boolean | null; needSeq: number | null };
type View = 'inbox' | 'starred' | 'ticket';
type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok' };
type Msgs = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; items: Message[] };

function describe(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

@Service()
export class Desk {
  readonly view = signal<View>('inbox');
  readonly filter = signal('');
  readonly notice = signal('');
  readonly load = signal<Load>({ state: 'loading' });
  readonly openId = signal<number | null>(null);
  readonly messages = signal<Msgs>({ state: 'loading' });
  readonly replies = signal<Message[]>([]);

  private readonly server = signal<Ticket[]>([]);
  private readonly overlays = signal<Record<string, Entry>>({});
  private fetchSeq = 0;
  private appliedSeq = 0;
  private loadedOnce = false;
  private ticketToken = 0;
  private closeFeed: (() => void) | null = null;

  readonly tickets = computed(() => {
    const ov = this.overlays();
    return this.server().map((t) => ({
      ...t,
      starred: ov['star:' + t.id]?.value ?? t.starred,
      unread: ov['read:' + t.id]?.value ?? t.unread,
    }));
  });
  readonly unreadCount = computed(() => this.tickets().filter((t) => t.unread).length);
  readonly starredCount = computed(() => this.tickets().filter((t) => t.starred).length);
  readonly current = computed(() => this.tickets().find((t) => t.id === this.openId()));
  readonly nextId = computed(() => {
    const list = this.server();
    const i = list.findIndex((t) => t.id === this.openId());
    return i >= 0 && i + 1 < list.length ? list[i + 1]!.id : null;
  });
  readonly shownMessages = computed(() => {
    const m = this.messages();
    return m.state === 'ok' ? [...m.items, ...this.replies()] : [];
  });

  constructor() {
    this.fetchAll();
  }

  private fetchAll(): number {
    const seq = ++this.fetchSeq;
    fetchTickets().then(
      (list) => {
        if (seq < this.appliedSeq) return;
        this.appliedSeq = seq;
        this.loadedOnce = true;
        this.server.set(list);
        this.load.set({ state: 'ok' });
        this.overlays.update((ov) => {
          const next: Record<string, Entry> = {};
          for (const [k, e] of Object.entries(ov)) {
            if (!(e.pending === 0 && e.needSeq !== null && seq >= e.needSeq)) next[k] = e;
          }
          return next;
        });
      },
      (err: unknown) => {
        if (this.loadedOnce) this.notice.set('could not refresh: ' + describe(err));
        else this.load.set({ state: 'error', message: describe(err) });
      },
    );
    return seq;
  }

  retryTickets(): void {
    this.load.set({ state: 'loading' });
    this.fetchAll();
  }

  refresh(): void {
    this.notice.set('');
    if (!this.loadedOnce) this.load.set({ state: 'loading' });
    this.fetchAll();
  }

  private begin(key: string, value: boolean): void {
    this.overlays.update((ov) => {
      const cur = ov[key];
      return {
        ...ov,
        [key]: {
          value,
          pending: (cur?.pending ?? 0) + 1,
          accepted: cur?.accepted ?? null,
          needSeq: cur?.needSeq ?? null,
        },
      };
    });
  }

  private accept(key: string, value: boolean): void {
    const seq = this.fetchAll();
    this.overlays.update((ov) => {
      const cur = ov[key];
      if (!cur) return ov;
      return { ...ov, [key]: { ...cur, pending: cur.pending - 1, accepted: value, needSeq: seq } };
    });
  }

  private decline(key: string): void {
    const cur = this.overlays()[key];
    if (!cur) return;
    const pending = cur.pending - 1;
    if (pending > 0) {
      this.overlays.update((ov) => ({ ...ov, [key]: { ...cur, pending } }));
    } else if (cur.accepted !== null) {
      const seq = this.fetchAll();
      this.overlays.update((ov) => ({
        ...ov,
        [key]: { ...cur, pending, value: cur.accepted as boolean, needSeq: seq },
      }));
    } else {
      this.overlays.update((ov) => {
        const next = { ...ov };
        delete next[key];
        return next;
      });
    }
  }

  toggleStar(id: number): void {
    const t = this.tickets().find((x) => x.id === id);
    if (!t) return;
    this.notice.set('');
    const value = !t.starred;
    const key = 'star:' + id;
    this.begin(key, value);
    setStarred(id, value).then(
      () => this.accept(key, value),
      (err: unknown) => {
        this.decline(key);
        this.notice.set('could not save star: ' + describe(err));
      },
    );
  }

  private markAsRead(id: number): void {
    const key = 'read:' + id;
    this.begin(key, false);
    markRead(id).then(
      () => this.accept(key, false),
      (err: unknown) => {
        this.decline(key);
        this.notice.set('could not mark read: ' + describe(err));
      },
    );
  }

  private stopFeed(): void {
    this.ticketToken++;
    this.closeFeed?.();
    this.closeFeed = null;
  }

  show(view: 'inbox' | 'starred'): void {
    this.stopFeed();
    this.openId.set(null);
    this.view.set(view);
  }

  open(id: number): void {
    this.stopFeed();
    this.openId.set(id);
    this.view.set('ticket');
    this.replies.set([]);
    const t = this.tickets().find((x) => x.id === id);
    if (t?.unread) this.markAsRead(id);
    const token = this.ticketToken;
    this.closeFeed = watchReplies(id, (reply) => {
      if (token === this.ticketToken) this.replies.update((r) => [...r, reply]);
    });
    this.loadMessages(id);
  }

  private loadMessages(id: number): void {
    const token = this.ticketToken;
    this.messages.set({ state: 'loading' });
    fetchMessages(id).then(
      (items) => {
        if (token === this.ticketToken) this.messages.set({ state: 'ok', items });
      },
      (err: unknown) => {
        if (token === this.ticketToken) this.messages.set({ state: 'error', message: describe(err) });
      },
    );
  }

  retryMessages(): void {
    const id = this.openId();
    if (id !== null) this.loadMessages(id);
  }
}
