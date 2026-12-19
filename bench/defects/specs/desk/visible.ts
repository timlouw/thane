// Visible tests: the agent sees and runs these. They cover part of the brief.
import type { Test } from '../../harness/app.ts';
import { MESSAGES, MESSAGE_ROWS, REPLY, ROWS, loaded, opened, withMarks } from './fixtures.ts';

export default [
  {
    name: 'on load: the tickets load',
    async run(app) {
      await app.see('inbox', 'loading tickets');
      await app.reads('unread-count', '0 unread');
      await app.reads('starred-count', '0 starred');
      await loaded(app);
      await app.rows('ticket', ROWS);
      await app.reads('unread-count', '2 unread');
      await app.reads('starred-count', '2 starred');
      await app.reads('notice', '');
    },
  },
  {
    name: 'a star shows at once and is saved',
    async run(app) {
      await loaded(app);
      await app.clickNear('ticket', 'Invoice missing', 'star');
      const starred = [ROWS[0]!, ROWS[1]!, 'Invoice missing (starred)', ROWS[3]!];
      await app.rows('ticket', starred);
      await app.reads('starred-count', '3 starred');
      await app.land('setStarred:3,true', { id: 3, starred: true });
      await app.land('fetchTickets:', withMarks({ 3: { starred: true } }));
      await app.rows('ticket', starred);
      await app.reads('starred-count', '3 starred');
    },
  },
  {
    name: 'opening a ticket shows its messages and its replies',
    async run(app) {
      await opened(app);
      await app.reads('subject', 'Invoice missing');
      await app.see('messages', 'loading messages');
      await app.land('fetchMessages:3', MESSAGES[3]);
      await app.rows('message', MESSAGE_ROWS[3]!);
      await app.feeding(['watchReplies:3']);
      await app.push('watchReplies:3', REPLY);
      await app.rows('message', [...MESSAGE_ROWS[3]!, 'Cara: Still nothing']);
    },
  },
  {
    name: 'a failing first load shows its message',
    async run(app) {
      await app.fail('fetchTickets:', 'timeout');
      await app.see('inbox', 'tickets error: timeout');
      await app.reads('unread-count', '0 unread');
    },
  },
] satisfies Test[];
