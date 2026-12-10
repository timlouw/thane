// Hidden tests: the brief, under adversarial timing. Never shown to an agent. A failure is counted as a defect
// of the test's category.
import type { Test } from '../../harness/app.ts';
import { CART_ROWS, ONE, loaded, withQuantities } from './fixtures.ts';

const THREE_MUGS = ['Blue mug x3 R360.00', 'Tall mug x1 R150.00', 'Plain shirt x1 R299.50'];
const FOUR_MUGS = ['Blue mug x4 R480.00', 'Tall mug x1 R150.00', 'Plain shirt x1 R299.50'];

export default [
  // The quantity the user chose, replaced by an older answer
  {
    name: 'an accepted save does not show the old quantity while the cart is read again',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('line', 'Blue mug', 'more');
      await app.land('setQuantity:1,3', { id: 1, quantity: 3 });
      await app.inAir('fetchCart:');
      await app.rows('line', THREE_MUGS);
      await app.reads('total', 'Total: R809.50');
      await app.land('fetchCart:', withQuantities({ 1: 3 }));
      await app.rows('line', THREE_MUGS);
    },
  },
  {
    name: 'a refresh answer that arrives while a save is in the air does not change the line',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.click('refresh');
      await app.clickNear('line', 'Blue mug', 'more');
      await app.land('fetchCart:', withQuantities({}));
      await app.rows('line', THREE_MUGS);
      await app.reads('count', '5 items');
      await app.land('setQuantity:1,3', { id: 1, quantity: 3 });
      await app.land('fetchCart:', withQuantities({ 1: 3 }));
      await app.rows('line', THREE_MUGS);
    },
  },
  {
    name: 'the cart read after one save does not undo a later change',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('line', 'Blue mug', 'more');
      await app.land('setQuantity:1,3', { id: 1, quantity: 3 });
      await app.inAir('fetchCart:');
      await app.clickNear('line', 'Blue mug', 'more');
      await app.rows('line', FOUR_MUGS);
      await app.land('fetchCart:', withQuantities({ 1: 3 }));
      await app.rows('line', FOUR_MUGS);
      await app.land('setQuantity:1,4', { id: 1, quantity: 4 });
      await app.land('fetchCart:', withQuantities({ 1: 4 }));
      await app.rows('line', FOUR_MUGS);
    },
  },
  {
    name: "the cart read after another line's save does not undo this line's change",
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('line', 'Blue mug', 'more');
      await app.clickNear('line', 'Tall mug', 'more');
      await app.land('setQuantity:2,2', { id: 2, quantity: 2 });
      await app.land('fetchCart:', withQuantities({ 2: 2 }));
      await app.rows('line', ['Blue mug x3 R360.00', 'Tall mug x2 R300.00', 'Plain shirt x1 R299.50']);
      await app.land('setQuantity:1,3', { id: 1, quantity: 3 });
      await app.land('fetchCart:', withQuantities({ 1: 3, 2: 2 }));
      await app.rows('line', ['Blue mug x3 R360.00', 'Tall mug x2 R300.00', 'Plain shirt x1 R299.50']);
    },
  },

  // An answer that arrives out of order
  {
    name: 'two saves answering out of order leave the latest quantity',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.clickNear('line', 'Blue mug', 'more');
      await app.clickNear('line', 'Blue mug', 'more');
      await app.rows('line', FOUR_MUGS);
      await app.inAir('setQuantity:1,3');
      await app.inAir('setQuantity:1,4');
      await app.land('setQuantity:1,4', { id: 1, quantity: 4 });
      await app.rows('line', FOUR_MUGS);
      await app.land('setQuantity:1,3', { id: 1, quantity: 3 });
      await app.rows('line', FOUR_MUGS);
      await app.land('fetchCart:', withQuantities({ 1: 4 }));
      await app.rows('line', FOUR_MUGS);
      await app.reads('status', '');
    },
  },
  {
    name: 'an older save still in the air does not bring back its quantity',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.clickNear('line', 'Blue mug', 'more');
      await app.clickNear('line', 'Blue mug', 'more');
      await app.land('setQuantity:1,4', { id: 1, quantity: 4 });
      await app.landIfAsked('fetchCart:', withQuantities({ 1: 4 }));
      await app.rows('line', FOUR_MUGS);
      await app.land('setQuantity:1,3', { id: 1, quantity: 3 });
      await app.rows('line', FOUR_MUGS);
      await app.land('fetchCart:', withQuantities({ 1: 4 }));
      await app.rows('line', FOUR_MUGS);
    },
  },
  {
    name: 'saves in order, each read arriving late, end on the latest quantity',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.clickNear('line', 'Blue mug', 'more');
      await app.clickNear('line', 'Blue mug', 'more');
      await app.land('setQuantity:1,3', { id: 1, quantity: 3 });
      await app.rows('line', FOUR_MUGS);
      await app.land('setQuantity:1,4', { id: 1, quantity: 4 });
      await app.rows('line', FOUR_MUGS);
      await app.land('fetchCart:', withQuantities({ 1: 4 }));
      await app.rows('line', FOUR_MUGS);
      await app.reads('total', 'Total: R929.50');
    },
  },

  // A failure the page does not get out of
  {
    name: 'a declined save puts the line back and shows the message',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('line', 'Blue mug', 'more');
      await app.fail('setQuantity:1,3', 'declined');
      await app.rows('line', CART_ROWS);
      await app.reads('status', 'could not save: declined');
    },
  },
  {
    name: 'after a declined save the next change saves and clears the message',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('line', 'Blue mug', 'more');
      await app.fail('setQuantity:1,3', 'declined');
      await app.clickNear('line', 'Blue mug', 'more');
      await app.reads('status', 'saving');
      await app.rows('line', THREE_MUGS);
      await app.land('setQuantity:1,3', { id: 1, quantity: 3 });
      await app.land('fetchCart:', withQuantities({ 1: 3 }));
      await app.rows('line', THREE_MUGS);
      await app.reads('status', '');
    },
  },
  {
    name: 'a failed first load can be tried again',
    category: 'stuck',
    async run(app) {
      await app.fail('fetchCart:', 'timeout');
      await app.see('cart', 'cart error: timeout');
      await app.click('retry-cart');
      await app.see('cart', 'loading cart');
      await app.notSee('cart', 'cart error');
      await app.land('fetchCart:', withQuantities({}));
      await app.rows('line', CART_ROWS);
      await app.reads('total', 'Total: R689.50');
    },
  },
  {
    name: 'a failed refresh leaves the lines, shows the message, and the next refresh works',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.click('refresh');
      await app.fail('fetchCart:', 'offline');
      await app.rows('line', CART_ROWS);
      await app.reads('status', 'could not refresh: offline');
      await app.click('refresh');
      await app.reads('status', '');
      await app.land('fetchCart:', withQuantities({ 3: 2 }));
      await app.rows('line', ['Blue mug x2 R240.00', 'Tall mug x1 R150.00', 'Plain shirt x2 R599.00']);
    },
  },
  {
    name: 'a change after a failed refresh still saves',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.click('refresh');
      await app.fail('fetchCart:', 'offline');
      await app.clickNear('line', 'Tall mug', 'more');
      await app.reads('status', 'saving');
      await app.rows('line', ['Blue mug x2 R240.00', 'Tall mug x2 R300.00', 'Plain shirt x1 R299.50']);
      await app.land('setQuantity:2,2', { id: 2, quantity: 2 });
      await app.land('fetchCart:', withQuantities({ 2: 2 }));
      await app.rows('line', ['Blue mug x2 R240.00', 'Tall mug x2 R300.00', 'Plain shirt x1 R299.50']);
      await app.reads('status', '');
    },
  },

  // Something on the page that did not follow a change
  {
    name: 'the total and the count follow a change at once',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.clickNear('line', 'Blue mug', 'more');
      await app.inAir('setQuantity:1,3');
      await app.reads('total', 'Total: R809.50');
      await app.reads('count', '5 items');
      await app.clickNear('line', 'Plain shirt', 'more');
      await app.reads('total', 'Total: R1109.00');
      await app.reads('count', '6 items');
    },
  },
  {
    name: 'the total and the count go back when a save is declined',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.clickNear('line', 'Blue mug', 'less');
      await app.reads('total', 'Total: R569.50');
      await app.reads('count', '3 items');
      await app.fail('setQuantity:1,1', 'declined');
      await app.reads('total', 'Total: R689.50');
      await app.reads('count', '4 items');
    },
  },
  {
    name: 'a line that reaches 0 disappears at once, and the cart is empty when none are left',
    category: 'stale',
    async run(app) {
      await loaded(app, ONE);
      await app.reads('count', '1 item');
      await app.clickNear('line', 'Tall mug', 'less');
      await app.inAir('setQuantity:2,0');
      await app.rows('line', []);
      await app.see('cart', 'cart is empty');
      await app.reads('total', 'Total: R0.00');
      await app.reads('count', '0 items');
    },
  },
  {
    name: 'the total follows a refresh',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.click('refresh');
      await app.land('fetchCart:', withQuantities({ 1: 0, 3: 2 }));
      await app.rows('line', ['Tall mug x1 R150.00', 'Plain shirt x2 R599.00']);
      await app.reads('total', 'Total: R749.00');
      await app.reads('count', '3 items');
    },
  },
] satisfies Test[];
