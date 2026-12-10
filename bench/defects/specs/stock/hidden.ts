// Hidden tests: the brief, with the feeds the page leaves open read from the backend. Never shown to an agent.
// A failure is counted as a defect of the test's category.
import type { Test } from '../../harness/app.ts';
import { PRODUCTS, TITLES, loaded, picked } from './fixtures.ts';

export default [
  // A feed that is still open after what showed it has gone
  {
    name: 'closing the panel closes the feed',
    category: 'leak',
    async run(app) {
      await picked(app);
      await app.feeding(['watchStock:1']);
      await app.click('close');
      await app.see('panel', 'pick a product');
      await app.feeding([]);
    },
  },
  {
    name: 'picking another product closes the feed of the one before',
    category: 'leak',
    async run(app) {
      await picked(app);
      await app.clickText('product', 'Tall mug');
      await app.see('panel', 'watching Tall mug');
      await app.feeding(['watchStock:2']);
    },
  },
  {
    name: 'pausing closes the feed, and resuming opens one that carries on',
    category: 'leak',
    async run(app) {
      await picked(app);
      await app.push('watchStock:1', 5);
      await app.click('pause');
      await app.reads('pause', 'resume');
      await app.feeding([]);
      await app.reads('stock', 'stock: 5');
      await app.reads('updates', '1 update');
      await app.click('pause');
      await app.reads('pause', 'pause');
      await app.feeding(['watchStock:1']);
      await app.push('watchStock:1', 7);
      await app.reads('stock', 'stock: 7');
      await app.reads('updates', '2 updates');
    },
  },
  {
    name: 'picking the product already shown opens no second feed and keeps what is shown',
    category: 'leak',
    async run(app) {
      await picked(app);
      await app.push('watchStock:1', 5);
      await app.clickText('product', 'Blue mug');
      await app.feeding(['watchStock:1']);
      await app.reads('stock', 'stock: 5');
      await app.reads('updates', '1 update');
      await app.push('watchStock:1', 6);
      await app.reads('updates', '2 updates');
    },
  },
  {
    name: 'going back and forth leaves one feed',
    category: 'leak',
    async run(app) {
      await picked(app);
      await app.clickText('product', 'Tall mug');
      await app.clickText('product', 'Blue mug');
      await app.clickText('product', 'Plain shirt');
      await app.clickText('product', 'Blue mug');
      await app.feeding(['watchStock:1']);
      await app.push('watchStock:1', 8);
      await app.reads('stock', 'stock: 8');
      await app.reads('updates', '1 update');
    },
  },
  {
    name: 'picking a product while paused opens only its feed',
    category: 'leak',
    async run(app) {
      await picked(app);
      await app.push('watchStock:1', 5);
      await app.click('pause');
      await app.clickText('product', 'Tall mug');
      await app.reads('pause', 'pause');
      await app.feeding(['watchStock:2']);
      await app.push('watchStock:2', 4);
      await app.reads('stock', 'stock: 4');
    },
  },
  {
    name: 'closing while paused, then picking again, leaves one feed',
    category: 'leak',
    async run(app) {
      await picked(app);
      await app.click('pause');
      await app.click('close');
      await app.feeding([]);
      await app.clickText('product', 'Blue mug');
      await app.reads('pause', 'pause');
      await app.feeding(['watchStock:1']);
    },
  },

  // Something on the page that did not follow a change
  {
    name: 'picking another product shows nothing of the one before',
    category: 'stale',
    async run(app) {
      await picked(app);
      await app.push('watchStock:1', 2);
      await app.reads('badge', 'low stock');
      await app.clickText('product', 'Tall mug');
      await app.see('panel', 'watching Tall mug');
      await app.notSee('panel', 'Blue mug');
      await app.reads('stock', 'stock: …');
      await app.reads('updates', '0 updates');
      await app.gone('badge');
    },
  },
  {
    name: 'the badge and the sold-out text follow the figure',
    category: 'stale',
    async run(app) {
      await picked(app);
      await app.push('watchStock:1', 3);
      await app.reads('badge', 'low stock');
      await app.push('watchStock:1', 4);
      await app.gone('badge');
      await app.push('watchStock:1', 1);
      await app.reads('badge', 'low stock');
      await app.push('watchStock:1', 0);
      await app.gone('badge');
      await app.reads('stock', 'stock: sold out');
      await app.push('watchStock:1', 9);
      await app.reads('stock', 'stock: 9');
      await app.reads('updates', '5 updates');
    },
  },
  {
    name: 'picking a product again after closing starts from nothing',
    category: 'stale',
    async run(app) {
      await picked(app);
      await app.push('watchStock:1', 2);
      await app.click('close');
      await app.clickText('product', 'Blue mug');
      await app.reads('stock', 'stock: …');
      await app.reads('updates', '0 updates');
      await app.gone('badge');
    },
  },
  {
    name: 'coming back to a product that was paused starts watching from nothing',
    category: 'stale',
    async run(app) {
      await picked(app);
      await app.push('watchStock:1', 5);
      await app.click('pause');
      await app.clickText('product', 'Tall mug');
      await app.clickText('product', 'Blue mug');
      await app.reads('pause', 'pause');
      await app.reads('stock', 'stock: …');
      await app.reads('updates', '0 updates');
    },
  },
  {
    name: 'the same figure twice counts as two updates',
    category: 'stale',
    async run(app) {
      await picked(app);
      await app.push('watchStock:1', 5);
      await app.push('watchStock:1', 5);
      await app.reads('stock', 'stock: 5');
      await app.reads('updates', '2 updates');
    },
  },

  // A failure the page does not get out of
  {
    name: 'retry after the products fail loads them',
    category: 'stuck',
    async run(app) {
      await app.fail('fetchProducts:', 'timeout');
      await app.see('products', 'products error: timeout');
      await app.click('retry-products');
      await app.see('products', 'loading products');
      await app.notSee('products', 'products error');
      await app.land('fetchProducts:', PRODUCTS);
      await app.rows('product', TITLES);
    },
  },
  {
    name: 'a second failure shows its own message, and a third try loads and can be picked from',
    category: 'stuck',
    async run(app) {
      await app.fail('fetchProducts:', 'timeout');
      await app.click('retry-products');
      await app.fail('fetchProducts:', 'offline');
      await app.see('products', 'products error: offline');
      await app.click('retry-products');
      await loaded(app);
      await app.rows('product', TITLES);
      await app.clickText('product', 'Plain shirt');
      await app.see('panel', 'watching Plain shirt');
      await app.feeding(['watchStock:3']);
    },
  },
] satisfies Test[];
