// Visible tests: the agent sees and runs these. They cover part of the brief.
import type { Test } from '../../harness/app.ts';
import { TITLES, loaded, picked } from './fixtures.ts';

export default [
  {
    name: 'on load: the products load',
    async run(app) {
      await app.see('products', 'loading products');
      await app.see('panel', 'pick a product');
      await loaded(app);
      await app.rows('product', TITLES);
    },
  },
  {
    name: 'picking a product opens its panel and its feed',
    async run(app) {
      await picked(app);
      await app.see('panel', 'watching Blue mug');
      await app.reads('stock', 'stock: …');
      await app.reads('updates', '0 updates');
      await app.reads('pause', 'pause');
      await app.gone('badge');
      await app.feeding(['watchStock:1']);
    },
  },
  {
    name: 'figures show as they arrive',
    async run(app) {
      await picked(app);
      await app.push('watchStock:1', 12);
      await app.reads('stock', 'stock: 12');
      await app.reads('updates', '1 update');
      await app.push('watchStock:1', 2);
      await app.reads('stock', 'stock: 2');
      await app.reads('updates', '2 updates');
      await app.reads('badge', 'low stock');
    },
  },
  {
    name: 'a failing product list shows its message',
    async run(app) {
      await app.fail('fetchProducts:', 'timeout');
      await app.see('products', 'products error: timeout');
    },
  },
] satisfies Test[];
