import { Injectable, computed, signal } from '@angular/core';
import { fetchMessages, fetchTickets, markRead, setStarred, watchReplies } from '../api.js';
import type { Message, Ticket } from '../api.js';

type Field = { value: boolean; latest: number; open: Set<number> };
type Overrides = Record<number, Field>;
type Kind = 'star' | 'read';
type View = 'inbox' | 'starred' | 'ticket';

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

@Injectable({ providedIn: 'root' })
export class Desk {
  readonly view = signal<View>('inbox');
  readonly filter = signal('');
  readonly notice = signal('');
  readonly status = signal<'loading' | 'error' | 'ready'>('loading');
  readonly error = signal('');

  private readonly server = signal<Ticket[]>([]);
  private readonly stars = signal<Overrides>({});
  private readonly reads = signal<Overrides>({});

  readonly tickets = computed(() => {
    const stars = this.stars();
    const reads = this.reads();
    return this.server().map((t) => ({
      ...t,
      starred: stars[t.id] ? stars[t.id]!.value : t.starred,
      unread: reads[t.id] ? reads[t.id]!.value : t.unread,
    }));
  });
  readonly unreadCount = computed(() => this.tickets().filter((t) => t.unread).length);
  readonly starredCount = computed(() => this.tickets().filter((t) => t.starred).length);
  readonly visible = computed(() => {
    const f = this.filter().toLowerCase();
    return this.tickets().filter((t) => t.subject.toLowerCase().includes(f));
  });
  readonly starredList = computed(() => this.tickets().filter((t) => t.starred));

  readonly openId = signal<number | null>(null);
  readonly current = computed(() => {
    const id = this.openId();
    return this.tickets().find((t) => t.id === id) ?? null;
  });
  readonly nextId = computed(() => {
    const list = this.tickets();
    const i = list.findIndex((t) => t.id === this.openId());
    return i >= 0 && i + 1 < list.length ? list[i + 1]!.id : null;
  });
  readonly loaded = signal<Message[] | null>(null);
  readonly replies = signal<Message[]>([]);
  readonly messagesError = signal('');
  readonly messages = computed(() => [...(this.loaded() ?? []), ...this.replies()]);

  private seq = 0;
  private applied = 0;
  private hasData = false;
  private token = 0;
  private msgToken = 0;
  private closeFeed: (() => void) | null = null;

  constructor() {
    void this.load(false);
  }

  /** Reads the tickets; true when the answer arrived. */
  private async load(isRefresh: boolean): Promise<boolean> {
    const mine = ++this.seq;
    if (!this.hasData) {
      this.status.set('loading');
    }
    try {
      const list = await fetchTickets();
      if (mine > this.applied) {
        this.applied = mine;
        this.server.set(list);
        this.hasData = true;
        this.status.set('ready');
      }
      return true;
    } catch (e) {
      if (this.hasData) {
        this.notice.set('could not refresh: ' + messageOf(e));
      } else if (mine === this.seq) {
        this.error.set(messageOf(e));
        this.status.set('error');
      }
      void isRefresh;
      return false;
    }
  }

  retry(): void {
    void this.load(false);
  }

  refresh(): void {
    this.notice.set('');
    void this.load(true);
  }

  private slot(kind: Kind) {
    return kind === 'star' ? this.stars : this.reads;
  }

  private begin(kind: Kind, id: number, value: boolean): number {
    const t = ++this.token;
    this.slot(kind).update((o) => {
      const old = o[id];
      return { ...o, [id]: { value, latest: t, open: new Set([...(old?.open ?? []), t]) } };
    });
    return t;
  }

  private finish(kind: Kind, id: number, t: number, declined: boolean): void {
    this.slot(kind).update((o) => {
      const f = o[id];
      if (!f) return o;
      const open = new Set(f.open);
      open.delete(t);
      const next = { ...o };
      if (open.size === 0 || (declined && f.latest === t)) {
        delete next[id];
      } else {
        next[id] = { ...f, open };
      }
      return next;
    });
  }

  private async save(kind: Kind, id: number, value: boolean): Promise<void> {
    const t = this.begin(kind, id, value);
    try {
      await (kind === 'star' ? setStarred(id, value) : markRead(id));
    } catch (e) {
      this.finish(kind, id, t, true);
      this.notice.set((kind === 'star' ? 'could not save star: ' : 'could not mark read: ') + messageOf(e));
      return;
    }
    const ok = await this.load(true);
    if (ok) {
      this.finish(kind, id, t, false);
    } else {
      this.slot(kind).update((o) => {
        const f = o[id];
        if (!f) return o;
        const open = new Set(f.open);
        open.delete(t);
        return { ...o, [id]: { ...f, open } };
      });
    }
  }

  toggleStar(id: number): void {
    this.notice.set('');
    const t = this.tickets().find((x) => x.id === id);
    if (!t) return;
    void this.save('star', id, !t.starred);
  }

  show(view: 'inbox' | 'starred'): void {
    this.leave();
    this.view.set(view);
  }

  private leave(): void {
    this.closeFeed?.();
    this.closeFeed = null;
    this.openId.set(null);
    this.msgToken++;
    this.loaded.set(null);
    this.replies.set([]);
  }

  open(id: number): void {
    this.leave();
    this.view.set('ticket');
    this.openId.set(id);
    const t = this.tickets().find((x) => x.id === id);
    if (t?.unread) {
      void this.save('read', id, false);
    }
    this.closeFeed = watchReplies(id, (reply) => {
      if (this.openId() === id) {
        this.replies.update((r) => [...r, reply]);
      }
    });
    this.loadMessages(id);
  }

  loadMessages(id: number): void {
    const mine = ++this.msgToken;
    this.loaded.set(null);
    this.messagesError.set('');
    fetchMessages(id).then(
      (m) => {
        if (mine === this.msgToken) this.loaded.set(m);
      },
      (e: unknown) => {
        if (mine === this.msgToken) this.messagesError.set(messageOf(e));
      },
    );
  }

  next(): void {
    const n = this.nextId();
    if (n !== null) this.open(n);
  }
}
