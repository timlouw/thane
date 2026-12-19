import { computed, defineComponent, html, onCleanup, repeat, signal, when } from 'thane';
import { fetchMessages } from '../api.js';
import {
  filter,
  inboxRows,
  label,


  notice,
  openTicket,
  opens,
  refresh,
  retryTickets,
  showTab,
  starredCount,
  starredRows,
  startFeed,
  rows,
  tickets,

  toggleStar,
  unreadCount,
  view,
  nextTicket,
} from './desk.store.js';



const Inbox = defineComponent(
  () => html`
    <div data-testid="inbox">
      <input data-testid="filter" bind:value=${filter} />
      ${when(
        tickets(),
        html`<ul>
          ${repeat(
            inboxRows(),
            (t) => html`<li>
              <span data-testid="ticket" @click=${openTicket(t.id)}>${label(t)}</span>
              <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
            </li>`,
            { key: 'id', empty: html`<li>no tickets</li>` },
          )}
        </ul>`,
        when(
          tickets.error(),
          (error) => html`<p>tickets error: ${error.message}</p><button data-testid="retry-tickets" @click=${retryTickets}>retry</button>`,
          html`<p>loading tickets</p>`,
        ),
      )}
    </div>
  `,
);

const Starred = defineComponent(
  () => html`
    <div data-testid="starred">
      ${when(
        tickets(),
        html`<ul>
          ${repeat(
            starredRows(),
            (t) => html`<li>
              <span data-testid="ticket" @click=${openTicket(t.id)}>${label(t)}</span>
              <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
            </li>`,
            { key: 'id', empty: html`<li>no starred tickets</li>` },
          )}
        </ul>`,
        when(
          tickets.error(),
          (error) => html`<p>tickets error: ${error.message}</p><button data-testid="retry-tickets" @click=${retryTickets}>retry</button>`,
          html`<p>loading tickets</p>`,
        ),
      )}
    </div>
  `,
);

const TicketView = defineComponent<{ id: number }>(({ props }) => {
  const replies = signal<{ id: number; author: string; text: string }[]>([]);
  const messages = computed(async () => fetchMessages(props.id));
  const ticket = computed(() => rows().find((t) => t.id === props.id));
  const next = computed(() => nextTicket(props.id));
  return {
    template: html`
      <div data-testid="ticket-view">
        ${when(
          ticket(),
          (t) => html`<div>
            <span data-testid="subject">${t.subject}</span>
            <button data-testid="star" @click=${toggleStar(t.id)}>${t.starred ? 'unstar' : 'star'}</button>
          </div>`,
        )}
        <div data-testid="messages">
        ${when(
          messages.loading(),
          html`<p>loading messages</p>`,
          when(
            messages,
            (loaded) => html`<div>
              ${repeat(
                [...loaded, ...replies()].map((m, i) => ({ key: i, line: `${m.author}: ${m.text}` })),
                (m) => html`<p data-testid="message">${m.line}</p>`,
                { key: 'key' },
              )}
            </div>`,
            {
              failed: html`<p>messages error: ${messages.error()?.message}</p>
                <button data-testid="retry-messages" @click=${messages.reload()}>retry</button>`,
            },
          ),
        )}
        </div>
        ${when(next(), (n) => html`<button data-testid="next" @click=${openTicket(n.id)}>next</button>`)}
      </div>
    `,
    onMount: () => {
      const stop = startFeed(props.id, (reply) => replies([...replies(), reply]));
      onCleanup(stop);
    },
  };
});

export const App = defineComponent(
  () => html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${showTab('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${showTab('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh}>refresh</button>
      <span data-testid="notice">${notice()}</span>
    </header>
    ${when(
      view() === 'inbox',
      html`${Inbox({})}`,
      when(view() === 'starred', html`${Starred({})}`, html`${repeat(opens(), (o) => TicketView({ id: o.id }), { key: 'seq' })}`),
    )}
  `,
);
