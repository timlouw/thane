// Hidden tests: the brief, under adversarial timing and with the feeds the page leaves open read from the backend.
// Never shown to an agent. A failure is counted as a defect of the test's category.
import type { Test } from '../../harness/app.ts';
import { MESSAGES, MESSAGE_ROWS, REPLY, ROWS, STARRED_ROWS, TICKETS, loaded, opened, withMarks } from './fixtures.ts';

/** the rows with the jammed printer starred */
const JAMMED_STARRED = ['Printer jammed (unread, starred)', ROWS[1]!, ROWS[2]!, ROWS[3]!];
const WITH_REPLY = [...MESSAGE_ROWS[3]!, 'Cara: Still nothing'];

export default [
  // Something on the page that did not follow a change
  {
    name: 'a star set in the inbox shows at once in its row, the starred count and the starred view',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.clickNear('ticket', 'Printer jammed', 'star');
      await app.inAir('setStarred:1,true');
      await app.rows('ticket', JAMMED_STARRED);
      await app.reads('starred-count', '3 starred');
      await app.click('tab-starred');
      await app.rows('ticket', ['Printer jammed (unread, starred)', ...STARRED_ROWS]);
    },
  },
  {
    name: 'a star cleared in the starred view leaves the list at once, and the inbox and the count follow',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.click('tab-starred');
      await app.rows('ticket', STARRED_ROWS);
      await app.clickNear('ticket', 'Login fails', 'star');
      await app.inAir('setStarred:2,false');
      await app.rows('ticket', ['Printer out of toner (starred)']);
      await app.reads('starred-count', '1 starred');
      await app.clickNear('ticket', 'Printer out of toner', 'star');
      await app.see('starred', 'no starred tickets');
      await app.reads('starred-count', '0 starred');
      await app.click('tab-inbox');
      await app.rows('ticket', [
        'Printer jammed (unread)',
        'Login fails (unread)',
        'Invoice missing',
        'Printer out of toner',
      ]);
    },
  },
  {
    name: 'opening an unread ticket marks it read at once, in the count and in its rows',
    category: 'stale',
    async run(app) {
      await opened(app, 'Login fails');
      await app.reads('subject', 'Login fails');
      await app.reads('star', 'unstar');
      await app.reads('unread-count', '1 unread');
      await app.inAir('markRead:2');
      await app.click('tab-starred');
      await app.rows('ticket', ['Login fails (starred)', 'Printer out of toner (starred)']);
      await app.click('tab-inbox');
      await app.rows('ticket', [ROWS[0]!, 'Login fails (starred)', ROWS[2]!, ROWS[3]!]);
      await app.reads('unread-count', '1 unread');
    },
  },
  {
    name: 'a star set in the open ticket shows in the count and in the lists',
    category: 'stale',
    async run(app) {
      await opened(app);
      await app.click('star');
      await app.reads('star', 'unstar');
      await app.reads('starred-count', '3 starred');
      await app.inAir('setStarred:3,true');
      await app.click('tab-starred');
      await app.rows('ticket', [STARRED_ROWS[0]!, 'Invoice missing (starred)', STARRED_ROWS[1]!]);
      await app.click('tab-inbox');
      await app.rows('ticket', [ROWS[0]!, ROWS[1]!, 'Invoice missing (starred)', ROWS[3]!]);
    },
  },
  {
    name: 'the filter keeps its text and its rows on coming back to the inbox',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.type('filter', 'PRINTER');
      const printers = ['Printer jammed (unread)', 'Printer out of toner (starred)'];
      await app.rows('ticket', printers);
      await app.click('tab-starred');
      await app.rows('ticket', STARRED_ROWS);
      await app.click('tab-inbox');
      await app.rows('ticket', printers);
      await app.clickText('ticket', 'Printer out of toner');
      await app.reads('subject', 'Printer out of toner');
      await app.click('tab-inbox');
      await app.rows('ticket', printers);
      await app.type('filter', 'nothing like it');
      await app.rows('ticket', []);
      await app.see('inbox', 'no tickets');
    },
  },
  {
    name: 'next shows the next ticket, and nothing of the one before',
    category: 'stale',
    async run(app) {
      await opened(app);
      await app.land('fetchMessages:3', MESSAGES[3]);
      await app.push('watchReplies:3', REPLY);
      await app.rows('message', WITH_REPLY);
      await app.click('next');
      await app.reads('subject', 'Printer out of toner');
      await app.see('messages', 'loading messages');
      await app.rows('message', []);
      await app.land('fetchMessages:4', MESSAGES[4]);
      await app.rows('message', MESSAGE_ROWS[4]!);
      await app.gone('next');
    },
  },

  // An answer that arrives out of order
  {
    name: 'opening one ticket and then another while the first loads ends with the second',
    category: 'race',
    async run(app) {
      await opened(app);
      await app.click('tab-inbox');
      await app.clickText('ticket', 'Printer out of toner');
      await app.land('fetchMessages:4', MESSAGES[4]);
      await app.land('fetchMessages:3', MESSAGES[3]);
      await app.reads('subject', 'Printer out of toner');
      await app.rows('message', MESSAGE_ROWS[4]!);
    },
  },
  {
    name: 'the messages of the ticket before, failing late, show no error',
    category: 'race',
    async run(app) {
      await opened(app);
      await app.click('next');
      await app.land('fetchMessages:4', MESSAGES[4]);
      await app.fail('fetchMessages:3', 'timeout');
      await app.notSee('messages', 'messages error');
      await app.rows('message', MESSAGE_ROWS[4]!);
    },
  },
  {
    name: 'next clicked twice while the messages load ends on the last ticket',
    category: 'race',
    async run(app) {
      await opened(app, 'Login fails');
      await app.click('next');
      await app.click('next');
      await app.land('fetchMessages:4', MESSAGES[4]);
      await app.land('fetchMessages:3', MESSAGES[3]);
      await app.land('fetchMessages:2', MESSAGES[2]);
      await app.reads('subject', 'Printer out of toner');
      await app.rows('message', MESSAGE_ROWS[4]!);
    },
  },
  {
    name: 'a reply that arrives before the messages shows after them',
    category: 'race',
    async run(app) {
      await opened(app);
      await app.push('watchReplies:3', REPLY);
      await app.see('messages', 'loading messages');
      await app.rows('message', []);
      await app.land('fetchMessages:3', MESSAGES[3]);
      await app.rows('message', WITH_REPLY);
    },
  },
  {
    name: 'two star saves of one ticket answered out of order leave the latest choice',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.clickNear('ticket', 'Printer jammed', 'star');
      await app.clickNear('ticket', 'Printer jammed', 'star');
      await app.rows('ticket', ROWS);
      await app.inAir('setStarred:1,true');
      await app.inAir('setStarred:1,false');
      await app.land('setStarred:1,false', { id: 1, starred: false });
      await app.rows('ticket', ROWS);
      await app.land('setStarred:1,true', { id: 1, starred: true });
      await app.rows('ticket', ROWS);
      await app.reads('starred-count', '2 starred');
      await app.land('fetchTickets:', TICKETS);
      await app.rows('ticket', ROWS);
    },
  },

  // A failure the page does not get out of
  {
    name: 'retry after the tickets fail loads them',
    category: 'stuck',
    async run(app) {
      await app.fail('fetchTickets:', 'timeout');
      await app.see('inbox', 'tickets error: timeout');
      await app.click('retry-tickets');
      await app.see('inbox', 'loading tickets');
      await app.notSee('inbox', 'tickets error');
      await loaded(app);
      await app.rows('ticket', ROWS);
      await app.reads('unread-count', '2 unread');
      await app.click('tab-starred');
      await app.rows('ticket', STARRED_ROWS);
    },
  },
  {
    name: 'a declined star goes back and shows the message, and the next star is saved and clears it',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('ticket', 'Printer jammed', 'star');
      await app.fail('setStarred:1,true', 'declined');
      await app.rows('ticket', ROWS);
      await app.reads('starred-count', '2 starred');
      await app.reads('notice', 'could not save star: declined');
      await app.clickNear('ticket', 'Printer jammed', 'star');
      await app.reads('notice', '');
      await app.rows('ticket', JAMMED_STARRED);
      await app.land('setStarred:1,true', { id: 1, starred: true });
      await app.land('fetchTickets:', withMarks({ 1: { starred: true } }));
      await app.rows('ticket', JAMMED_STARRED);
      await app.reads('starred-count', '3 starred');
    },
  },
  {
    name: 'retry after the messages fail loads them',
    category: 'stuck',
    async run(app) {
      await opened(app);
      await app.fail('fetchMessages:3', 'timeout');
      await app.see('messages', 'messages error: timeout');
      await app.click('retry-messages');
      await app.see('messages', 'loading messages');
      await app.notSee('messages', 'messages error');
      await app.land('fetchMessages:3', MESSAGES[3]);
      await app.rows('message', MESSAGE_ROWS[3]!);
    },
  },
  {
    name: 'a failed refresh keeps the lists and shows the message, and the next refresh works',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.click('refresh');
      await app.fail('fetchTickets:', 'offline');
      await app.rows('ticket', ROWS);
      await app.reads('notice', 'could not refresh: offline');
      await app.click('refresh');
      await app.reads('notice', '');
      await app.land('fetchTickets:', withMarks({ 2: { unread: false } }));
      await app.rows('ticket', [ROWS[0]!, 'Login fails (starred)', ROWS[2]!, ROWS[3]!]);
      await app.reads('unread-count', '1 unread');
    },
  },
  {
    name: 'a declined read mark makes the ticket unread again, and opening it again marks it read',
    category: 'stuck',
    async run(app) {
      await opened(app, 'Printer jammed');
      await app.reads('unread-count', '1 unread');
      await app.fail('markRead:1', 'offline');
      await app.reads('notice', 'could not mark read: offline');
      await app.reads('unread-count', '2 unread');
      await app.click('tab-inbox');
      await app.rows('ticket', ROWS);
      await app.clickText('ticket', 'Printer jammed');
      await app.reads('unread-count', '1 unread');
      await app.land('markRead:1', { id: 1, unread: false });
      await app.land('fetchTickets:', withMarks({ 1: { unread: false } }));
      await app.reads('unread-count', '1 unread');
    },
  },

  // A feed that is still open after what showed it has gone
  {
    name: 'leaving the ticket view closes the feed',
    category: 'leak',
    async run(app) {
      await opened(app);
      await app.feeding(['watchReplies:3']);
      await app.click('tab-inbox');
      await app.rows('ticket', ROWS);
      await app.feeding([]);
      await app.clickText('ticket', 'Invoice missing');
      await app.feeding(['watchReplies:3']);
      await app.click('tab-starred');
      await app.feeding([]);
    },
  },
  {
    name: 'next closes the feed of the ticket before',
    category: 'leak',
    async run(app) {
      await opened(app);
      await app.click('next');
      await app.reads('subject', 'Printer out of toner');
      await app.feeding(['watchReplies:4']);
    },
  },
  {
    name: 'retrying the messages keeps one feed',
    category: 'leak',
    async run(app) {
      await opened(app);
      await app.fail('fetchMessages:3', 'timeout');
      await app.click('retry-messages');
      await app.land('fetchMessages:3', MESSAGES[3]);
      await app.feeding(['watchReplies:3']);
      await app.push('watchReplies:3', REPLY);
      await app.rows('message', WITH_REPLY);
    },
  },
  {
    name: 'going from ticket to ticket every way there is leaves one feed',
    category: 'leak',
    async run(app) {
      await opened(app);
      await app.click('next');
      await app.click('tab-starred');
      await app.clickText('ticket', 'Login fails');
      await app.click('tab-inbox');
      await app.clickText('ticket', 'Invoice missing');
      await app.click('next');
      await app.feeding(['watchReplies:4']);
      await app.push('watchReplies:4', { id: 42, author: 'Dan', text: 'Any news?' });
      await app.land('fetchMessages:4', MESSAGES[4]);
      await app.rows('message', [...MESSAGE_ROWS[4]!, 'Dan: Any news?']);
    },
  },

  // The user's choice, replaced by an older answer
  {
    name: 'a refresh answer that arrives while a star is saved does not change it',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.click('refresh');
      await app.clickNear('ticket', 'Printer jammed', 'star');
      await app.land('fetchTickets:', TICKETS);
      await app.rows('ticket', JAMMED_STARRED);
      await app.reads('starred-count', '3 starred');
      await app.land('setStarred:1,true', { id: 1, starred: true });
      await app.land('fetchTickets:', withMarks({ 1: { starred: true } }));
      await app.rows('ticket', JAMMED_STARRED);
    },
  },
  {
    name: 'an accepted star does not show the old value while the tickets are read again',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('ticket', 'Printer out of toner', 'star');
      await app.land('setStarred:4,false', { id: 4, starred: false });
      await app.inAir('fetchTickets:');
      const cleared = [ROWS[0]!, ROWS[1]!, ROWS[2]!, 'Printer out of toner'];
      await app.rows('ticket', cleared);
      await app.reads('starred-count', '1 starred');
      await app.land('fetchTickets:', withMarks({ 4: { starred: false } }));
      await app.rows('ticket', cleared);
    },
  },
  {
    name: 'the read after one star does not undo a star set since on another ticket',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('ticket', 'Printer jammed', 'star');
      await app.land('setStarred:1,true', { id: 1, starred: true });
      await app.inAir('fetchTickets:');
      await app.clickNear('ticket', 'Invoice missing', 'star');
      const both = [JAMMED_STARRED[0]!, ROWS[1]!, 'Invoice missing (starred)', ROWS[3]!];
      await app.land('fetchTickets:', withMarks({ 1: { starred: true } }));
      await app.rows('ticket', both);
      await app.reads('starred-count', '4 starred');
      await app.land('setStarred:3,true', { id: 3, starred: true });
      await app.land('fetchTickets:', withMarks({ 1: { starred: true }, 3: { starred: true } }));
      await app.rows('ticket', both);
    },
  },
  {
    name: 'a read of the tickets that arrives while a ticket is marked read does not make it unread again',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.click('refresh');
      await app.clickText('ticket', 'Printer jammed');
      await app.land('fetchTickets:', TICKETS);
      await app.reads('unread-count', '1 unread');
      await app.click('tab-inbox');
      const read = ['Printer jammed', ROWS[1]!, ROWS[2]!, ROWS[3]!];
      await app.rows('ticket', read);
      await app.land('markRead:1', { id: 1, unread: false });
      await app.land('fetchTickets:', withMarks({ 1: { unread: false } }));
      await app.rows('ticket', read);
      await app.reads('unread-count', '1 unread');
    },
  },
  {
    name: 'a star set in the open ticket keeps its read mark, and the read after the mark keeps the star',
    category: 'wiped',
    async run(app) {
      await opened(app, 'Printer jammed');
      await app.click('star');
      await app.reads('star', 'unstar');
      await app.reads('unread-count', '1 unread');
      await app.land('markRead:1', { id: 1, unread: false });
      await app.land('fetchTickets:', withMarks({ 1: { unread: false } }));
      await app.reads('star', 'unstar');
      await app.reads('starred-count', '3 starred');
      await app.reads('unread-count', '1 unread');
      await app.land('setStarred:1,true', { id: 1, starred: true });
      await app.land('fetchTickets:', withMarks({ 1: { unread: false, starred: true } }));
      await app.reads('star', 'unstar');
      await app.reads('starred-count', '3 starred');
    },
  },
  {
    name: 'a read of the tickets after a save keeps the replies shown',
    category: 'wiped',
    async run(app) {
      await opened(app);
      await app.land('fetchMessages:3', MESSAGES[3]);
      await app.push('watchReplies:3', REPLY);
      await app.click('star');
      await app.land('setStarred:3,true', { id: 3, starred: true });
      await app.land('fetchTickets:', withMarks({ 3: { starred: true } }));
      await app.reads('star', 'unstar');
      await app.rows('message', WITH_REPLY);
      await app.feeding(['watchReplies:3']);
    },
  },
] satisfies Test[];
