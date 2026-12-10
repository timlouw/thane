// Hidden tests: the brief, under adversarial timing. Never shown to an agent. A failure is counted as a defect
// of the test's category.
import type { Test } from '../../harness/app.ts';
import { ALL, ALL_ROWS, D1, D3, MUGS, MUG_ROWS, SHIRTS, SHIRT_ROWS, loaded, selected } from './fixtures.ts';

export default [
  // An answer that arrives out of order
  {
    name: 'a category answer landing late does not replace the current list',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.click('category-mugs');
      await app.click('category-shirts');
      await app.land('fetchProducts:shirts', SHIRTS);
      await app.land('fetchProducts:mugs', MUGS);
      await app.rows('product', SHIRT_ROWS);
      await app.reads('count', '2 products');
    },
  },
  {
    name: 'a category failing late shows no error',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.click('category-mugs');
      await app.click('category-shirts');
      await app.land('fetchProducts:shirts', SHIRTS);
      await app.fail('fetchProducts:mugs', 'timeout');
      await app.notSee('list', 'list error');
      await app.rows('product', SHIRT_ROWS);
    },
  },
  {
    name: 'an answer for a category left and come back to does not show the other category',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.click('category-mugs');
      await app.click('category-all');
      await app.landIfAsked('fetchProducts:all', ALL);
      await app.land('fetchProducts:mugs', MUGS);
      await app.rows('product', ALL_ROWS);
      await app.reads('count', '4 products');
    },
  },
  {
    name: 'details landing out of order show the selected product',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.clickText('product', 'Plain shirt');
      await app.clickText('product', 'Blue mug');
      await app.land('fetchProduct:1', D1);
      await app.land('fetchProduct:3', D3);
      await app.see('detail', 'Blue mug', 'Holds 300 ml');
      await app.notSee('detail', 'Cotton');
    },
  },
  {
    name: 'a detail failing late does not replace the selected product',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.clickText('product', 'Plain shirt');
      await app.clickText('product', 'Blue mug');
      await app.land('fetchProduct:1', D1);
      await app.fail('fetchProduct:3', 'timeout');
      await app.see('detail', 'Blue mug', 'Holds 300 ml');
      await app.notSee('detail', 'detail error');
    },
  },

  // A failure the page does not get out of
  {
    name: 'retry after a list failure loads the list',
    category: 'stuck',
    async run(app) {
      await app.fail('fetchProducts:all', 'timeout');
      await app.see('list', 'list error: timeout');
      await app.click('retry-list');
      await app.see('list', 'loading all');
      await app.notSee('list', 'list error');
      await app.land('fetchProducts:all', ALL);
      await app.rows('product', ALL_ROWS);
      await app.notSee('list', 'list error');
    },
  },
  {
    name: 'a second list failure shows its own message, and a third try loads',
    category: 'stuck',
    async run(app) {
      await app.fail('fetchProducts:all', 'timeout');
      await app.click('retry-list');
      await app.fail('fetchProducts:all', 'offline');
      await app.see('list', 'list error: offline');
      await app.notSee('list', 'timeout');
      await app.click('retry-list');
      await app.land('fetchProducts:all', ALL);
      await app.rows('product', ALL_ROWS);
    },
  },
  {
    name: 'changing the category after a list failure shows loading, then the list',
    category: 'stuck',
    async run(app) {
      await app.fail('fetchProducts:all', 'timeout');
      await app.click('category-mugs');
      await app.see('list', 'loading mugs');
      await app.notSee('list', 'list error');
      await app.land('fetchProducts:mugs', MUGS);
      await app.rows('product', MUG_ROWS);
    },
  },
  {
    name: 'retry after not found shows the product',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickText('product', 'Plain shirt');
      await app.land('fetchProduct:3', null);
      await app.see('detail', 'detail error: product #3 not found');
      await app.click('retry-detail');
      await app.inAir('fetchProduct:3');
      await app.see('detail', 'loading #3');
      await app.land('fetchProduct:3', D3);
      await app.see('detail', 'Plain shirt', 'Cotton, regular fit');
      await app.notSee('detail', 'not found');
    },
  },
  {
    name: 'retry after a detail failure shows the product',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickText('product', 'Plain shirt');
      await app.fail('fetchProduct:3', 'timeout');
      await app.see('detail', 'detail error: timeout');
      await app.click('retry-detail');
      await app.see('detail', 'loading #3');
      await app.land('fetchProduct:3', D3);
      await app.see('detail', 'Plain shirt', 'Cotton, regular fit');
      await app.notSee('detail', 'detail error');
    },
  },
  {
    name: 'selecting another product after a detail failure shows loading, not the old message',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickText('product', 'Plain shirt');
      await app.fail('fetchProduct:3', 'timeout');
      await app.clickText('product', 'Blue mug');
      await app.see('detail', 'loading #1');
      await app.notSee('detail', 'detail error');
      await app.land('fetchProduct:1', D1);
      await app.see('detail', 'Blue mug', 'Holds 300 ml');
    },
  },
  {
    name: 'a failing list leaves the detail alone',
    category: 'stuck',
    async run(app) {
      await selected(app);
      await app.click('category-shirts');
      await app.fail('fetchProducts:shirts', 'timeout');
      await app.see('list', 'list error: timeout');
      await app.see('detail', 'Plain shirt', 'Cotton, regular fit');
    },
  },
  {
    name: 'a failing detail leaves the list alone',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickText('product', 'Plain shirt');
      await app.fail('fetchProduct:3', 'timeout');
      await app.see('detail', 'detail error: timeout');
      await app.rows('product', ALL_ROWS);
      await app.reads('count', '4 products');
    },
  },

  // Something on the page that did not follow a change
  {
    name: 'the count follows the list',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.reads('count', '4 products');
      await app.click('category-mugs');
      await app.reads('count', '0 products');
      await app.land('fetchProducts:mugs', MUGS);
      await app.reads('count', '2 products');
      await app.click('category-shirts');
      await app.land('fetchProducts:shirts', [SHIRTS[0]]);
      await app.reads('count', '1 product');
    },
  },
  {
    name: 'a category with no products says so',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.click('category-shirts');
      await app.land('fetchProducts:shirts', []);
      await app.see('list', 'no products');
      await app.rows('product', []);
      await app.reads('count', '0 products');
    },
  },
  {
    name: 'the detail shows nothing of the product selected before while the next loads',
    category: 'stale',
    async run(app) {
      await selected(app, D1);
      await app.clickText('product', 'Plain shirt');
      await app.see('detail', 'loading #3');
      await app.notSee('detail', 'Blue mug', 'Holds 300 ml');
    },
  },
  {
    name: 'the selected mark moves with the selection',
    category: 'stale',
    async run(app) {
      await selected(app, D1);
      await app.attribute('product', 'Blue mug', 'aria-current', 'true');
      await app.countWith('product', 'aria-current', 'true', 1);
      await app.clickText('product', 'Plain shirt');
      await app.attribute('product', 'Plain shirt', 'aria-current', 'true');
      await app.countWith('product', 'aria-current', 'true', 1);
    },
  },
  {
    name: 'the selection is cleared when its product is not in the new category',
    category: 'stale',
    async run(app) {
      await selected(app, D3);
      await app.click('category-mugs');
      await app.see('detail', 'Plain shirt');
      await app.land('fetchProducts:mugs', MUGS);
      await app.see('detail', 'select a product');
      await app.notSee('detail', 'Plain shirt');
      await app.countWith('product', 'aria-current', 'true', 0);
    },
  },
  {
    name: 'a selection that was cleared does not come back with its product',
    category: 'stale',
    async run(app) {
      await selected(app, D3);
      await app.click('category-mugs');
      await app.land('fetchProducts:mugs', MUGS);
      await app.see('detail', 'select a product');
      await app.click('category-all');
      await app.landIfAsked('fetchProducts:all', ALL);
      await app.rows('product', ALL_ROWS);
      await app.see('detail', 'select a product');
      await app.countWith('product', 'aria-current', 'true', 0);
    },
  },
  {
    name: 'the selection stays when its product is in the new category',
    category: 'stale',
    async run(app) {
      await selected(app, D1);
      await app.click('category-mugs');
      await app.land('fetchProducts:mugs', MUGS);
      await app.landIfAsked('fetchProduct:1', D1);
      await app.see('detail', 'Blue mug', 'Holds 300 ml');
      await app.attribute('product', 'Blue mug', 'aria-current', 'true');
    },
  },
] satisfies Test[];
