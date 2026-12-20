import { defineComponent, html, repeat, when } from 'thane';
import {
  dismissed, filter, inboxList, saveRead, saveStar, messages, nextId, notice, openTicket, refresh, replies,
  showTab, star, starredCount, starredList, tickets, unreadCount, view, current, type Ticket,
} from './desk.store.js';

const Row = defineComponent<{ ticket: Ticket }>(({ props }) => html`
  <li>
    <span data-testid="ticket" @click=${openTicket(props.ticket.id)}>${props.ticket.subject}${props.ticket.unread && props.ticket.starred ? ' (unread, starred)' : props.ticket.unread ? ' (unread)' : props.ticket.starred ? ' (starred)' : ''}</span>
    <button data-testid="star" @click=${star(props.ticket)}>${props.ticket.starred ? 'unstar' : 'star'}</button>
  </li>
`);

const Inbox = defineComponent(() => html`
  <div data-testid="inbox">
    <input data-testid="filter" bind:value=${filter} />
    ${when(
      tickets,
      html`<ul>${repeat(inboxList(), (t) => Row({ ticket: t }), { key: 'id', empty: html`<li>no tickets</li>` })}</ul>`,
      { loading: html`<p>loading tickets</p>`, failed: html`<p>tickets error: ${tickets.error()?.message}</p><button data-testid="retry-tickets" @click=${tickets.reload()}>retry</button>` },
    )}
  </div>
`);

const Starred = defineComponent(() => html`
  <div data-testid="starred">
    ${when(
      tickets,
      html`<ul>${repeat(starredList(), (t) => Row({ ticket: t }), { key: 'id', empty: html`<li>no starred tickets</li>` })}</ul>`,
      { loading: html`<p>loading tickets</p>`, failed: html`<p>tickets error: ${tickets.error()?.message}</p><button data-testid="retry-tickets" @click=${tickets.reload()}>retry</button>` },
    )}
  </div>
`);

const TicketView = defineComponent(() => html`
  <div data-testid="ticket-view">
    ${when(current(), (t) => html`<span data-testid="subject">${t.subject}</span><button data-testid="star" @click=${star(t)}>${t.starred ? 'unstar' : 'star'}</button>`)}
    <div data-testid="messages">
      ${when(
        messages.loading(),
        html`<p>loading messages</p>`,
        when(
          messages,
          html`${repeat(messages() ?? [], (m) => html`<p data-testid="message">${m.author}: ${m.text}</p>`, { key: 'id' })}${repeat(replies(), (m) => html`<p data-testid="message">${m.author}: ${m.text}</p>`, { key: 'id' })}`,
          { failed: html`<p>messages error: ${messages.error()?.message}</p><button data-testid="retry-messages" @click=${messages.reload()}>retry</button>` },
        ),
      )}
    </div>
    ${when(nextId(), (id) => html`<button data-testid="next" @click=${openTicket(id)}>next</button>`)}
  </div>
`);

export const App = defineComponent(() => html`
  <header>
    <span data-testid="unread-count">${unreadCount()} unread</span>
    <span data-testid="starred-count">${starredCount()} starred</span>
    <button data-testid="tab-inbox" @click=${showTab('inbox')}>Inbox</button>
    <button data-testid="tab-starred" @click=${showTab('starred')}>Starred</button>
    <button data-testid="refresh" @click=${refresh()}>Refresh</button>
    <div data-testid="notice" data-failed=${saveStar.error() ?? saveRead.error() ? "yes" : null}>${notice()}${tickets.error() && tickets() && !dismissed() ? 'could not refresh: ' + tickets.error()?.message : ''}</div>
  </header>
  ${when(view() === 'inbox', html`${Inbox({})}`)}
  ${when(view() === 'starred', html`${Starred({})}`)}
  ${when(view() === 'ticket', html`${TicketView({})}`)}
`);
