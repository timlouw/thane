import { defineComponent, html, repeat, when } from 'thane';
import { filter, filtered, messages, current, nextId, open, replies, star, starredRows, tickets } from './desk.store.js';
import { TicketRow } from './ticket-row.component.js';

export const Inbox = defineComponent(
  () => html`
    <div data-testid="inbox">
      <input data-testid="filter" bind:value=${filter} />
      ${when(
        tickets,
        html`
          <div>
            ${repeat(filtered(), (t) => TicketRow({ ticket: t }), {
              key: 'id',
              empty: html`<p>no tickets</p>`,
            })}
          </div>
        `,
        {
          loading: html`<p>loading tickets</p>`,
          failed: html`<p>tickets error: ${tickets.error()?.message}</p><button data-testid="retry-tickets" @click=${tickets.reload()}>retry</button>`,
        },
      )}
    </div>
  `,
);

export const Starred = defineComponent(
  () => html`
    <div data-testid="starred">
      ${when(
        tickets,
        html`
          <div>
            ${repeat(starredRows(), (t) => TicketRow({ ticket: t }), {
              key: 'id',
              empty: html`<p>no starred tickets</p>`,
            })}
          </div>
        `,
        {
          loading: html`<p>loading tickets</p>`,
          failed: html`<p>tickets error: ${tickets.error()?.message}</p><button data-testid="retry-tickets" @click=${tickets.reload()}>retry</button>`,
        },
      )}
    </div>
  `,
);

export const TicketView = defineComponent(
  () => html`
    <div data-testid="ticket-view">
      ${when(
        current(),
        (t) => html`
          <div>
            <span data-testid="subject">${t.subject}</span>
            <button data-testid="star" @click=${star(t)}>${t.starred ? 'unstar' : 'star'}</button>
          </div>
        `,
      )}
      <div data-testid="messages">
        ${when(
          messages.loading(),
          html`<p>loading messages</p>`,
          when(
            messages,
            html`
              <div>
                ${repeat(messages() ?? [], (m) => html`<p data-testid="message">${m.author}: ${m.text}</p>`, { key: 'id' })}
                ${repeat(replies(), (m) => html`<p data-testid="message">${m.author}: ${m.text}</p>`, { key: 'id' })}
              </div>
            `,
            {
              failed: html`<p>messages error: ${messages.error()?.message}</p><button data-testid="retry-messages" @click=${messages.reload()}>retry</button>`,
            },
          ),
        )}
      </div>
      ${when(nextId(), (id) => html`<button data-testid="next" @click=${open(id)}>next</button>`)}
    </div>
  `,
);
