import { computed, defineComponent, effect, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchMessages, watchReplies } from '../api.js';
import type { Message } from '../api.js';
import {
  current,
  filter,
  filtered,
  label,
  loadError,
  load,
  nextTicket,
  notice,
  openId,
  openTicket,
  refresh,
  starredCount,
  starredTickets,
  status,
  toggleStar,
  unreadCount,
  view,
} from './desk.store.js';

export const InboxView = defineComponent(() => {
  return html`
    <section data-testid="inbox">
      <input data-testid="filter" bind:value=${filter} />
      ${when(
        status() === 'loading',
        html`<p>loading tickets</p>`,
        when(
          status() === 'error',
          html`<p>tickets error: ${loadError()} <button data-testid="retry-tickets" @click=${load()}>retry</button></p>`,
          html`<ul>
            ${repeat(
              filtered(),
              (t) => html`<li>
                <span data-testid="ticket" @click=${openTicket(t.id)}>${label(t)}</span>
                <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
              </li>`,
              { key: 'id', empty: html`<li>no tickets</li>` },
            )}
          </ul>`,
        ),
      )}
    </section>
  `;
});

export const StarredView = defineComponent(() => {
  return html`
    <section data-testid="starred">
      ${when(
        status() === 'loading',
        html`<p>loading tickets</p>`,
        when(
          status() === 'error',
          html`<p>tickets error: ${loadError()} <button data-testid="retry-tickets" @click=${load()}>retry</button></p>`,
          html`<ul>
            ${repeat(
              starredTickets(),
              (t) => html`<li>
                <span data-testid="ticket" @click=${openTicket(t.id)}>${label(t)}</span>
                <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
              </li>`,
              { key: 'id', empty: html`<li>no starred tickets</li>` },
            )}
          </ul>`,
        ),
      )}
    </section>
  `;
});

type Row = { key: string; author: string; text: string };

export const TicketView = defineComponent(() => {
  const replies = signal<Message[]>([]);
  const msgs = computed(async () => {
    const id = openId();
    if (id === undefined) return { id, list: [] as Message[] };
    return { id, list: await fetchMessages(id) };
  });
  effect(() => {
    const id = openId();
    replies([]);
    if (id === undefined) return;
    const close = watchReplies(id, (reply) => replies([...replies(), reply]));
    onCleanup(close);
  });
  const ready = computed(() => {
    const m = msgs();
    return m !== undefined && m.id === openId() && !msgs.loading();
  });
  const rows = computed((): Row[] => {
    const m = msgs();
    if (m === undefined || m.id !== openId()) return [];
    return [
      ...m.list.map((x) => ({ key: 'm' + x.id, author: x.author, text: x.text })),
      ...replies().map((x, i) => ({ key: 'r' + i, author: x.author, text: x.text })),
    ];
  });
  return html`
    <section data-testid="ticket-view">
      ${when(
        current(),
        (t) => html`<h2 data-testid="subject">${t.subject}</h2>
          <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>`,
      )}
      <div data-testid="messages">
        ${when(
          ready(),
          html`${repeat(
            rows(),
            (r) => html`<p data-testid="message">${r.author}: ${r.text}</p>`,
            { key: 'key' },
          )}`,
          when(
            msgs.loading(),
            html`<p>loading messages</p>`,
            when(
              msgs.error(),
              (e) => html`<p>messages error: ${e.message} <button data-testid="retry-messages" @click=${msgs.reload()}>retry</button></p>`,
              html`<p>loading messages</p>`,
            ),
          ),
        )}
      </div>
      ${when(nextTicket(), (n) => html`<button data-testid="next" @click=${openTicket(n.id)}>next</button>`)}
    </section>
  `;
});

export const App = defineComponent(() => {
  return html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${view('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${view('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh}>Refresh</button>
      <p data-testid="notice">${notice()}</p>
    </header>
    ${when(
      view() === 'inbox',
      html`${InboxView()}`,
      when(view() === 'starred', html`${StarredView()}`, html`${TicketView()}`),
    )}
  `;
});
