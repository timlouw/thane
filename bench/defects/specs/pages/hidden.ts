// Hidden tests: the brief, under adversarial timing. Never shown to an agent. A failure is counted as a defect
// of the test's category.
import type { App, Test } from '../../harness/app.ts';
import { LE, LEE, ORDERS, loaded, page, read, rowsOf, rowsOfIds, without } from './fixtures.ts';

/** the first page, then the second, both loaded, and the first shown again while it is read */
async function backOnFirst(app: App): Promise<void> {
  await loaded(app);
  await app.click('next');
  await app.land(read(2), page(2));
  await app.click('prev');
}

export default [
  // Something on the page that did not follow a change
  {
    name: 'the pager and the count follow a kept page shown again',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.type('search', 'lee');
      await app.land(read(1, 'lee'), page(1, LEE));
      await app.reads('pager', 'Page 1 of 1');
      await app.reads('count', '4 orders');
      await app.type('search', '');
      await app.rows('order', rowsOf(1));
      await app.reads('pager', 'Page 1 of 3');
      await app.reads('count', '12 orders');
      await app.reads('status', 'refreshing');
      await app.countWith('next', 'disabled', '', 0);
    },
  },
  {
    name: 'refresh drops the pages kept, the other pages too',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.click('next');
      await app.land(read(2), page(2));
      await app.click('refresh');
      await app.see('orders', 'loading orders');
      await app.rows('order', []);
      await app.reads('pager', 'Page 2');
      await app.reads('count', '');
      await app.reads('status', '');
      await app.land(read(2), page(2));
      await app.click('prev');
      await app.see('orders', 'loading orders');
      await app.rows('order', []);
      await app.reads('status', '');
      await app.land(read(1), page(1));
      await app.rows('order', rowsOf(1));
    },
  },
  {
    name: 'the pager, the count and next follow the page read after an archive',
    category: 'stale',
    async run(app) {
      const eleven = without(112);
      await app.land(read(1), page(1, eleven));
      await app.reads('pager', 'Page 1 of 3');
      await app.clickNear('order', '#101', 'archive');
      await app.land('archiveOrder:101', { id: 101 });
      await app.land(read(1), page(1, without(112, 101)));
      await app.reads('pager', 'Page 1 of 2');
      await app.reads('count', '10 orders');
      await app.click('next');
      await app.land(read(2), page(2, without(112, 101)));
      await app.rows('order', rowsOfIds(107, 108, 109, 110, 111));
      await app.reads('pager', 'Page 2 of 2');
      await app.countWith('next', 'disabled', '', 1);
    },
  },
  {
    name: 'next is disabled while the page shown has no answer and on the last page; prev on the first',
    category: 'stale',
    async run(app) {
      await app.countWith('prev', 'disabled', '', 1);
      await app.countWith('next', 'disabled', '', 1);
      await loaded(app);
      await app.countWith('next', 'disabled', '', 0);
      await app.click('next');
      await app.countWith('prev', 'disabled', '', 0);
      await app.countWith('next', 'disabled', '', 1);
      await app.land(read(2), page(2));
      await app.countWith('next', 'disabled', '', 0);
      await app.click('next');
      await app.land(read(3), page(3));
      await app.rows('order', rowsOf(3));
      await app.reads('pager', 'Page 3 of 3');
      await app.countWith('next', 'disabled', '', 1);
      await app.click('prev');
      await app.click('prev');
      await app.countWith('prev', 'disabled', '', 1);
    },
  },
  {
    name: 'a kept page read again shows the new answer, its pager and its count',
    category: 'stale',
    async run(app) {
      const seven = ORDERS.slice(0, 7);
      await backOnFirst(app);
      await app.land(read(1), page(1, seven));
      await app.reads('pager', 'Page 1 of 2');
      await app.reads('count', '7 orders');
      await app.click('next');
      await app.rows('order', rowsOf(2));
      await app.reads('pager', 'Page 2 of 3');
      await app.reads('status', 'refreshing');
      await app.land(read(2), page(2, seven));
      await app.rows('order', rowsOf(2, seven));
      await app.reads('pager', 'Page 2 of 2');
      await app.reads('count', '7 orders');
      await app.countWith('next', 'disabled', '', 1);
    },
  },
  {
    name: 'a change of the search goes back to page 1',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.click('next');
      await app.land(read(2), page(2));
      await app.type('search', 'lee');
      await app.reads('pager', 'Page 1');
      await app.inAir(read(1, 'lee'));
      await app.countWith('prev', 'disabled', '', 1);
      await app.land(read(1, 'lee'), page(1, LEE));
      await app.rows('order', rowsOf(1, LEE));
      await app.reads('pager', 'Page 1 of 1');
    },
  },

  // An answer that arrives out of order
  {
    name: 'a page left before its answer arrives does not show it, nor end the reading of the page shown',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.click('next');
      await app.click('prev');
      await app.rows('order', rowsOf(1));
      await app.land(read(2), page(2));
      await app.rows('order', rowsOf(1));
      await app.reads('pager', 'Page 1 of 3');
      await app.reads('status', 'refreshing');
      await app.land(read(1), page(1));
      await app.reads('status', '');
    },
  },
  {
    name: 'two pages answered out of order leave the page shown',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.click('next');
      await app.land(read(2), page(2));
      await app.click('next');
      await app.land(read(3), page(3));
      await app.click('prev');
      await app.click('prev');
      await app.land(read(1), page(1, without(101)));
      await app.land(read(2), page(2));
      await app.rows('order', rowsOf(1, without(101)));
      await app.reads('pager', 'Page 1 of 3');
      await app.reads('count', '11 orders');
      await app.reads('status', '');
    },
  },
  {
    name: 'searches answered out of order show the latest search',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.type('search', 'le');
      await app.type('search', 'lee');
      await app.land(read(1, 'lee'), page(1, LEE));
      await app.land(read(1, 'le'), page(1, LE));
      await app.rows('order', rowsOf(1, LEE));
      await app.reads('count', '4 orders');
    },
  },
  {
    name: 'a page asked before a search does not show after it',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.click('next');
      await app.type('search', 'lee');
      await app.land(read(2), page(2));
      await app.see('orders', 'loading orders');
      await app.rows('order', []);
      await app.reads('pager', 'Page 1');
      await app.reads('count', '');
      await app.land(read(1, 'lee'), page(1, LEE));
      await app.rows('order', rowsOf(1, LEE));
    },
  },
  {
    name: 'a page that fails after it was left shows no error',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.click('next');
      await app.click('prev');
      await app.fail(read(2), 'timeout');
      await app.notSee('orders', 'could not');
      await app.rows('order', rowsOf(1));
      await app.reads('status', 'refreshing');
      await app.gone('retry');
      await app.land(read(1), page(1));
      await app.reads('status', '');
    },
  },
  {
    name: 'the page read after an archive does not show on the page shown since',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.clickNear('order', '#103', 'archive');
      await app.land('archiveOrder:103', { id: 103 });
      await app.click('next');
      await app.land(read(1), page(1, without(103)));
      await app.see('orders', 'loading orders');
      await app.rows('order', []);
      await app.land(read(2), page(2, without(103)));
      await app.rows('order', rowsOf(2, without(103)));
      await app.reads('pager', 'Page 2 of 3');
      await app.reads('count', '11 orders');
    },
  },

  // A failure the page does not get out of
  {
    name: 'a failed first page can be tried again',
    category: 'stuck',
    async run(app) {
      await app.fail(read(1), 'timeout');
      await app.see('orders', 'could not load orders: timeout');
      await app.click('retry');
      await app.see('orders', 'loading orders');
      await app.notSee('orders', 'could not');
      await app.gone('retry');
      await loaded(app);
      await app.rows('order', rowsOf(1));
      await app.reads('pager', 'Page 1 of 3');
    },
  },
  {
    name: 'a failed page left and come back to is read again',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.click('next');
      await app.fail(read(2), 'timeout');
      await app.see('orders', 'could not load orders: timeout');
      await app.click('prev');
      await app.rows('order', rowsOf(1));
      await app.notSee('orders', 'could not');
      await app.reads('status', 'refreshing');
      await app.land(read(1), page(1));
      await app.click('next');
      await app.see('orders', 'loading orders');
      await app.notSee('orders', 'could not');
      await app.land(read(2), page(2));
      await app.rows('order', rowsOf(2));
      await app.reads('status', '');
    },
  },
  {
    name: 'a kept page whose new read fails keeps its rows and can be tried again',
    category: 'stuck',
    async run(app) {
      await backOnFirst(app);
      await app.fail(read(1), 'offline');
      await app.rows('order', rowsOf(1));
      await app.reads('status', 'could not refresh: offline');
      await app.click('retry');
      await app.reads('status', 'refreshing');
      await app.gone('retry');
      await app.land(read(1), page(1, without(101)));
      await app.rows('order', rowsOf(1, without(101)));
      await app.reads('status', '');
    },
  },
  {
    name: 'refresh after a failed first page reads it again',
    category: 'stuck',
    async run(app) {
      await app.fail(read(1), 'timeout');
      await app.see('orders', 'could not load orders: timeout');
      await app.click('refresh');
      await app.see('orders', 'loading orders');
      await app.notSee('orders', 'could not');
      await loaded(app);
      await app.rows('order', rowsOf(1));
    },
  },
  {
    name: 'a declined archive puts the row back and shows the message',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('order', '#103', 'archive');
      await app.rows('order', rowsOfIds(101, 102, 104, 105));
      await app.fail('archiveOrder:103', 'locked');
      await app.rows('order', rowsOf(1));
      await app.reads('notice', 'could not archive #103: locked');
    },
  },
  {
    name: 'after a declined archive the next archive is saved and the message goes',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('order', '#103', 'archive');
      await app.fail('archiveOrder:103', 'locked');
      await app.clickNear('order', '#104', 'archive');
      await app.reads('notice', '');
      await app.rows('order', rowsOfIds(101, 102, 103, 105));
      await app.land('archiveOrder:104', { id: 104 });
      await app.land(read(1), page(1, without(104)));
      await app.rows('order', rowsOfIds(101, 102, 103, 105, 106));
      await app.reads('notice', '');
    },
  },
  {
    name: 'an archive declined while another page is shown puts the row back on its own page',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('order', '#103', 'archive');
      await app.click('next');
      await app.land(read(2), page(2));
      await app.fail('archiveOrder:103', 'locked');
      await app.rows('order', rowsOf(2));
      await app.reads('notice', 'could not archive #103: locked');
      await app.click('prev');
      await app.rows('order', rowsOf(1));
    },
  },

  // The user's archive, undone by an answer read while it was saved
  {
    name: 'a read of the page that lands while an archive is saved does not bring the row back',
    category: 'wiped',
    async run(app) {
      await backOnFirst(app);
      await app.clickNear('order', '#103', 'archive');
      await app.land(read(1), page(1));
      await app.rows('order', rowsOfIds(101, 102, 104, 105));
      await app.land('archiveOrder:103', { id: 103 });
      await app.rows('order', rowsOfIds(101, 102, 104, 105));
      await app.land(read(1), page(1, without(103)));
      await app.rows('order', rowsOfIds(101, 102, 104, 105, 106));
    },
  },
  {
    name: 'the page read after one archive does not bring back another still being saved',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('order', '#103', 'archive');
      await app.clickNear('order', '#104', 'archive');
      await app.land('archiveOrder:103', { id: 103 });
      await app.land(read(1), page(1, without(103)));
      await app.rows('order', rowsOfIds(101, 102, 105, 106));
      await app.land('archiveOrder:104', { id: 104 });
      await app.land(read(1), page(1, without(103, 104)));
      await app.rows('order', rowsOfIds(101, 102, 105, 106, 107));
    },
  },
  {
    name: 'an archived row stays off a page shown again from what was kept',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('order', '#103', 'archive');
      await app.click('next');
      await app.land(read(2), page(2));
      await app.click('prev');
      await app.rows('order', rowsOfIds(101, 102, 104, 105));
      await app.land('archiveOrder:103', { id: 103 });
      await app.rows('order', rowsOfIds(101, 102, 104, 105));
      await app.land(read(1), page(1, without(103)));
      await app.rows('order', rowsOfIds(101, 102, 104, 105, 106));
    },
  },
  {
    name: 'an order archived in a search stays off the list without the search',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.type('search', 'lee');
      await app.land(read(1, 'lee'), page(1, LEE));
      await app.clickNear('order', '#104', 'archive');
      await app.land('archiveOrder:104', { id: 104 });
      await app.land(
        read(1, 'lee'),
        page(
          1,
          LEE.filter((order) => order.id !== 104),
        ),
      );
      await app.rows('order', rowsOfIds(101, 107, 111));
      await app.type('search', '');
      await app.rows('order', rowsOfIds(101, 102, 103, 105));
      await app.reads('status', 'refreshing');
      await app.land(read(1), page(1, without(104)));
      await app.rows('order', rowsOfIds(101, 102, 103, 105, 106));
    },
  },
] satisfies Test[];
