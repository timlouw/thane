import { defineComponent, effect, html, onCleanup, untrack, when } from 'thane';
import { watchReplies } from '../api.js';
import {
  notice, openId, openSeq, refresh, replies, saveRead, saveStar, show, starredCount, tickets, unreadCount, view,
} from './desk.store.js';
import { Inbox, Starred, TicketView } from './views.component.js';

export const App = defineComponent(() => {
  effect(() => {
    openSeq();
    const id = openId();
    replies([]);
    if (id === undefined) return;
    let open = true;
    const stop = watchReplies(id, (reply) => {
      if (open) replies([...replies(), reply]);
    });
    onCleanup(() => {
      open = false;
      stop();
    });
  });
  effect(() => {
    const error = saveStar.error();
    if (error) notice(`could not save star: ${error.message}`);
  });
  effect(() => {
    const error = saveRead.error();
    if (error) notice(`could not mark read: ${error.message}`);
  });
  effect(() => {
    const error = tickets.error();
    if (error && untrack(() => tickets() !== undefined)) notice(`could not refresh: ${error.message}`);
  });

  return html`
    <header>
      <span data-testid="unread-count">${unreadCount()} unread</span>
      <span data-testid="starred-count">${starredCount()} starred</span>
      <button data-testid="tab-inbox" @click=${show('inbox')}>Inbox</button>
      <button data-testid="tab-starred" @click=${show('starred')}>Starred</button>
      <button data-testid="refresh" @click=${refresh()}>Refresh</button>
      <div data-testid="notice">${notice()}</div>
    </header>
    ${when(
      view() === 'inbox',
      html`${Inbox({})}`,
      when(view() === 'starred', html`${Starred({})}`, html`${TicketView({})}`),
    )}
  `;
});
