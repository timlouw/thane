// Visible tests: the agent sees and runs these. They cover part of the brief.
import type { Test } from '../../harness/app.ts';
import { CART_ROWS, loaded, withQuantities } from './fixtures.ts';

export default [
  {
    name: 'on load: the cart loads',
    async run(app) {
      await app.see('cart', 'loading cart');
      await app.reads('total', 'Total: R0.00');
      await app.reads('count', '0 items');
      await loaded(app);
      await app.rows('line', CART_ROWS);
      await app.reads('total', 'Total: R689.50');
      await app.reads('count', '4 items');
      await app.reads('status', '');
    },
  },
  {
    name: 'more shows the new quantity at once and saves it',
    async run(app) {
      await loaded(app);
      await app.clickNear('line', 'Blue mug', 'more');
      await app.rows('line', ['Blue mug x3 R360.00', 'Tall mug x1 R150.00', 'Plain shirt x1 R299.50']);
      await app.reads('status', 'saving');
      await app.inAir('setQuantity:1,3');
      await app.land('setQuantity:1,3', { id: 1, quantity: 3 });
      await app.land('fetchCart:', withQuantities({ 1: 3 }));
      await app.rows('line', ['Blue mug x3 R360.00', 'Tall mug x1 R150.00', 'Plain shirt x1 R299.50']);
      await app.reads('status', '');
    },
  },
  {
    name: 'a failing first load shows its message',
    async run(app) {
      await app.fail('fetchCart:', 'timeout');
      await app.see('cart', 'cart error: timeout');
      await app.reads('total', 'Total: R0.00');
    },
  },
  {
    name: "refresh shows the server's cart",
    async run(app) {
      await loaded(app);
      await app.click('refresh');
      await app.rows('line', CART_ROWS);
      await app.land('fetchCart:', withQuantities({ 2: 4 }));
      await app.rows('line', ['Blue mug x2 R240.00', 'Tall mug x4 R600.00', 'Plain shirt x1 R299.50']);
    },
  },
] satisfies Test[];
