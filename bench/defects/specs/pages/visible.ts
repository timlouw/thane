// Visible tests: the agent sees and runs these. They cover part of the brief.
import type { Test } from '../../harness/app.ts';
import { LEE, loaded, page, read, rowsOf, rowsOfIds, without } from './fixtures.ts';

export default [
  {
    name: 'on load: the first page loads',
    async run(app) {
      await app.see('orders', 'loading orders');
      await app.reads('pager', 'Page 1');
      await app.reads('count', '');
      await loaded(app);
      await app.rows('order', rowsOf(1));
      await app.reads('pager', 'Page 1 of 3');
      await app.reads('count', '12 orders');
      await app.reads('status', '');
      await app.reads('notice', '');
    },
  },
  {
    name: 'next shows the page after; prev shows the page before at once and reads it again',
    async run(app) {
      await loaded(app);
      await app.click('next');
      await app.see('orders', 'loading orders');
      await app.rows('order', []);
      await app.reads('pager', 'Page 2');
      await app.land(read(2), page(2));
      await app.rows('order', rowsOf(2));
      await app.reads('pager', 'Page 2 of 3');
      await app.click('prev');
      await app.rows('order', rowsOf(1));
      await app.reads('status', 'refreshing');
      await app.land(read(1), page(1, without(101)));
      await app.rows('order', rowsOf(1, without(101)));
      await app.reads('count', '11 orders');
      await app.reads('status', '');
    },
  },
  {
    name: 'a search shows page 1 of the orders that match',
    async run(app) {
      await loaded(app);
      await app.type('search', 'lee');
      await app.see('orders', 'loading orders');
      await app.land(read(1, 'lee'), page(1, LEE));
      await app.rows('order', rowsOf(1, LEE));
      await app.reads('pager', 'Page 1 of 1');
      await app.reads('count', '4 orders');
    },
  },
  {
    name: 'archive takes the row off at once, saves it, and reads the page again',
    async run(app) {
      await loaded(app);
      await app.clickNear('order', '#103', 'archive');
      await app.rows('order', rowsOfIds(101, 102, 104, 105));
      await app.land('archiveOrder:103', { id: 103 });
      await app.reads('status', 'refreshing');
      await app.land(read(1), page(1, without(103)));
      await app.rows('order', rowsOfIds(101, 102, 104, 105, 106));
      await app.reads('count', '11 orders');
      await app.reads('status', '');
      await app.reads('notice', '');
    },
  },
] satisfies Test[];
