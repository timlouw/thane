// Visible tests: the agent sees and runs these. They cover part of the brief.
import type { Test } from '../../harness/app.ts';
import { ALL_ROWS, D3, MUGS, MUG_ROWS, loaded } from './fixtures.ts';

export default [
  {
    name: 'on load: the products load',
    async run(app) {
      await app.see('list', 'loading all');
      await app.reads('count', '0 products');
      await app.see('detail', 'select a product');
      await loaded(app);
      await app.rows('product', ALL_ROWS);
      await app.reads('count', '4 products');
    },
  },
  {
    name: 'changing the category loads its products',
    async run(app) {
      await loaded(app);
      await app.click('category-mugs');
      await app.see('list', 'loading mugs');
      await app.land('fetchProducts:mugs', MUGS);
      await app.rows('product', MUG_ROWS);
    },
  },
  {
    name: 'selecting a product loads its detail',
    async run(app) {
      await loaded(app);
      await app.clickText('product', 'Plain shirt');
      await app.see('detail', 'loading #3');
      await app.land('fetchProduct:3', D3);
      await app.see('detail', 'Plain shirt', 'R299.50', 'Cotton, regular fit');
      await app.attribute('product', 'Plain shirt', 'aria-current', 'true');
    },
  },
  {
    name: 'a failing list shows its message',
    async run(app) {
      await app.fail('fetchProducts:all', 'timeout');
      await app.see('list', 'list error: timeout');
      await app.reads('count', '0 products');
    },
  },
] satisfies Test[];
