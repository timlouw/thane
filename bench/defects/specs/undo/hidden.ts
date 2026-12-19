// Hidden tests: the brief, under adversarial timing. Never shown to an agent. A failure is counted as a defect
// of the test's category.
import type { Test } from '../../harness/app.ts';
import { ROWS, TASKS, loaded, rename, saved, server, shows, task } from './fixtures.ts';

const OAT = { 1: { title: 'Buy oat milk' } };

export default [
  // A change the user made, replaced by an older answer
  {
    name: 'an accepted toggle does not show the old mark while the list is read again',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      await app.land('setDone:1,true', task(1, { done: true }));
      await app.inAir('fetchTasks:');
      await app.rows('task', shows({ 1: { done: true } }));
      await app.reads('count', '3 of 5 done');
      await app.land('fetchTasks:', server({ 1: { done: true } }));
      await app.rows('task', shows({ 1: { done: true } }));
    },
  },
  {
    name: 'a read that lands while a rename is saved keeps the new title',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await rename(app, 'Buy milk', 'Buy oat milk');
      await app.clickNear('task', 'Pay rent', 'done');
      await app.land('setDone:3,true', task(3, { done: true }));
      await app.land('fetchTasks:', server({ 3: { done: true } }));
      await app.rows('task', shows({ ...OAT, 3: { done: true } }));
      await saved(app, 'renameTask:1,Buy oat milk', task(1, OAT[1]), server({ ...OAT, 3: { done: true } }));
      await app.rows('task', shows({ ...OAT, 3: { done: true } }));
    },
  },
  {
    name: 'a read that lands while a delete is saved does not bring the row back',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Fix the bike', 'delete');
      await app.clickNear('task', 'Buy milk', 'done');
      await app.land('setDone:1,true', task(1, { done: true }));
      await app.land('fetchTasks:', server({ 1: { done: true } }));
      await app.rows('task', shows({ 1: { done: true }, 5: null }));
      await app.reads('count', '3 of 4 done');
      await saved(app, 'deleteTask:5', { id: 5 }, server({ 1: { done: true }, 5: null }));
      await app.rows('task', shows({ 1: { done: true }, 5: null }));
    },
  },
  {
    name: 'a read that lands while the undo of a delete is saved keeps the row',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Pay rent', 'delete');
      await saved(app, 'deleteTask:3', { id: 3 }, server({ 3: null }));
      await app.rows('task', shows({ 3: null }));
      await app.click('undo');
      await app.rows('task', ROWS);
      await app.clickNear('task', 'Buy milk', 'done');
      await app.land('setDone:1,true', task(1, { done: true }));
      await app.land('fetchTasks:', server({ 1: { done: true }, 3: null }));
      await app.rows('task', shows({ 1: { done: true } }));
      await app.reads('count', '3 of 5 done');
      await saved(app, 'restoreTask:3', task(3), server({ 1: { done: true } }));
      await app.rows('task', shows({ 1: { done: true } }));
    },
  },
  {
    name: 'a read that lands while an undo is saved keeps what the undo put back',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await rename(app, 'Buy milk', 'Buy oat milk');
      await saved(app, 'renameTask:1,Buy oat milk', task(1, OAT[1]), server(OAT));
      await app.click('undo');
      await app.rows('task', ROWS);
      await app.clickNear('task', 'Pay rent', 'done');
      await app.land('setDone:3,true', task(3, { done: true }));
      await app.land('fetchTasks:', server({ ...OAT, 3: { done: true } }));
      await app.rows('task', shows({ 3: { done: true } }));
      await saved(app, 'renameTask:1,Buy milk', task(1), server({ 3: { done: true } }));
      await app.rows('task', shows({ 3: { done: true } }));
    },
  },
  {
    name: 'the list read after one save does not undo a later change of the same task',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      await app.land('setDone:1,true', task(1, { done: true }));
      await app.inAir('fetchTasks:');
      await app.clickNear('task', 'Buy milk', 'done');
      await app.rows('task', ROWS);
      await app.land('fetchTasks:', server({ 1: { done: true } }));
      await app.rows('task', ROWS);
      await app.reads('count', '2 of 5 done');
      await saved(app, 'setDone:1,false', task(1), TASKS);
      await app.rows('task', ROWS);
    },
  },
  {
    name: 'what is typed stays when the list is read while the editor is open',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Pay rent', 'done');
      await app.land('setDone:3,true', task(3, { done: true }));
      await app.inAir('fetchTasks:');
      await app.clickNear('task', 'Buy milk', 'edit');
      await app.type('title-input', 'Buy oat milk');
      // another device renamed the task meanwhile: the row shows it, the editor keeps what was typed
      await app.land('fetchTasks:', server({ 1: { title: 'Buy milk and bread' }, 3: { done: true } }));
      await app.rows('task', shows({ 1: { title: 'Buy milk and bread' }, 3: { done: true } }));
      await app.reads('title-input', '');
      await app.click('save');
      await app.rows('task', shows({ ...OAT, 3: { done: true } }));
      await app.inAir('renameTask:1,Buy oat milk');
    },
  },
  {
    name: 'what is typed stays when the list is read while a change of the same task is saved',
    category: 'wiped',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      await app.clickNear('task', 'Buy milk', 'edit');
      await app.type('title-input', 'Buy oat milk');
      await app.land('setDone:1,true', task(1, { done: true }));
      await app.land('fetchTasks:', server({ 1: { done: true } }));
      await app.rows('task', shows({ 1: { done: true } }));
      await app.reads('title-input', '');
      await app.click('save');
      await app.rows('task', shows({ 1: { title: 'Buy oat milk', done: true } }));
      await app.inAir('renameTask:1,Buy oat milk');
    },
  },

  // An answer that arrives out of order
  {
    name: 'two renames of one task answering out of order leave the latest title',
    category: 'race',
    async run(app) {
      const SOY = { 1: { title: 'Buy soy milk' } };
      await loaded(app);
      await rename(app, 'Buy milk', 'Buy oat milk');
      await rename(app, 'Buy oat milk', 'Buy soy milk');
      await app.rows('task', shows(SOY));
      await app.inAir('renameTask:1,Buy oat milk');
      await app.land('renameTask:1,Buy soy milk', task(1, SOY[1]));
      await app.rows('task', shows(SOY));
      await app.land('renameTask:1,Buy oat milk', task(1, OAT[1]));
      await app.rows('task', shows(SOY));
      await app.land('fetchTasks:', server(SOY));
      await app.rows('task', shows(SOY));
      await app.reads('saving', '');
    },
  },
  {
    name: 'a rename and its undo answering out of order leave the title before',
    category: 'race',
    async run(app) {
      await loaded(app);
      await rename(app, 'Buy milk', 'Buy oat milk');
      await app.click('undo');
      await app.rows('task', ROWS);
      await app.reads('undo', 'Undo (0)');
      await saved(app, 'renameTask:1,Buy milk', task(1), TASKS);
      await app.rows('task', ROWS);
      await app.land('renameTask:1,Buy oat milk', task(1, OAT[1]));
      await app.rows('task', ROWS);
      await app.land('fetchTasks:', TASKS);
      await app.rows('task', ROWS);
    },
  },
  {
    name: 'an older toggle still in the air does not bring back its mark',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Pay rent', 'done');
      await app.clickNear('task', 'Pay rent', 'done');
      await app.rows('task', ROWS);
      await saved(app, 'setDone:3,false', task(3), TASKS);
      await app.rows('task', ROWS);
      await app.land('setDone:3,true', task(3, { done: true }));
      await app.rows('task', ROWS);
      await app.reads('count', '2 of 5 done');
      await app.land('fetchTasks:', TASKS);
      await app.rows('task', ROWS);
    },
  },
  {
    name: 'a save declined after a later save of the same task was accepted leaves the later choice',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      await app.clickNear('task', 'Buy milk', 'done');
      await saved(app, 'setDone:1,false', task(1), TASKS);
      await app.fail('setDone:1,true', 'declined');
      await app.rows('task', ROWS);
      await app.reads('count', '2 of 5 done');
      await app.reads('message', 'could not mark "Buy milk" done: declined');
    },
  },
  {
    name: 'a delete and its undo answering out of order leave the row',
    category: 'race',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Pay rent', 'delete');
      await app.click('undo');
      await app.rows('task', ROWS);
      await app.land('restoreTask:3', task(3));
      await app.rows('task', ROWS);
      await app.land('deleteTask:3', { id: 3 });
      await app.rows('task', ROWS);
      await app.reads('count', '2 of 5 done');
      await app.land('fetchTasks:', TASKS);
      await app.rows('task', ROWS);
    },
  },

  // A failure the page does not get out of
  {
    name: 'a declined toggle is taken back with a message naming it, and the next change clears it',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      await app.fail('setDone:1,true', 'declined');
      await app.rows('task', ROWS);
      await app.reads('message', 'could not mark "Buy milk" done: declined');
      await app.reads('saving', '');
      await app.clickNear('task', 'Pay rent', 'done');
      await app.reads('message', '');
      await app.reads('saving', 'saving');
      await saved(app, 'setDone:3,true', task(3, { done: true }), server({ 3: { done: true } }));
      await app.rows('task', shows({ 3: { done: true } }));
      await app.reads('saving', '');
    },
  },
  {
    name: 'a declined delete brings the row back in its place, and it can be deleted again',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Pay rent', 'delete');
      await app.rows('task', shows({ 3: null }));
      await app.fail('deleteTask:3', 'locked');
      await app.rows('task', ROWS);
      await app.reads('message', 'could not delete "Pay rent": locked');
      await app.reads('undo', 'Undo (0)');
      await app.clickNear('task', 'Pay rent', 'delete');
      await app.rows('task', shows({ 3: null }));
      await app.reads('message', '');
      await saved(app, 'deleteTask:3', { id: 3 }, server({ 3: null }));
      await app.rows('task', shows({ 3: null }));
      await app.reads('undo', 'Undo (1)');
    },
  },
  {
    name: 'a declined undo puts the change back while it is saving, and Undo can take it back again',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      await app.click('undo');
      await app.rows('task', ROWS);
      await app.fail('setDone:1,false', 'declined');
      await app.rows('task', shows({ 1: { done: true } }));
      await app.reads('message', 'could not mark "Buy milk" not done: declined');
      await app.reads('undo', 'Undo (1)');
      await saved(app, 'setDone:1,true', task(1, { done: true }), server({ 1: { done: true } }));
      await app.rows('task', shows({ 1: { done: true } }));
      await app.click('undo');
      await app.rows('task', ROWS);
      await app.reads('message', '');
      await saved(app, 'setDone:1,false', task(1), TASKS);
      await app.rows('task', ROWS);
      await app.reads('undo', 'Undo (0)');
    },
  },
  {
    name: 'a declined change is taken back on its own, and the changes around it stay',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      await rename(app, 'Pay rent', 'Pay the rent');
      await app.clickNear('task', 'Fix the bike', 'delete');
      await app.fail('setDone:1,true', 'declined');
      await app.rows('task', shows({ 3: { title: 'Pay the rent' }, 5: null }));
      await app.reads('count', '2 of 4 done');
      await app.reads('saving', 'saving');
      await app.reads('message', 'could not mark "Buy milk" done: declined');
      await app.reads('undo', 'Undo (2)');
      await app.click('undo');
      await app.rows('task', shows({ 3: { title: 'Pay the rent' } }));
      await app.inAir('restoreTask:5');
      await app.reads('undo', 'Undo (1)');
    },
  },
  {
    name: 'a declined toggle is taken back at once while a toggle of another task is saving',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      await app.clickNear('task', 'Pay rent', 'done');
      await app.fail('setDone:1,true', 'declined');
      await app.rows('task', shows({ 3: { done: true } }));
      await app.reads('count', '3 of 5 done');
      await app.reads('message', 'could not mark "Buy milk" done: declined');
      await app.reads('undo', 'Undo (1)');
      await saved(app, 'setDone:3,true', task(3, { done: true }), server({ 3: { done: true } }));
      await app.rows('task', shows({ 3: { done: true } }));
      await app.reads('saving', '');
    },
  },
  {
    name: 'a failed first load can be tried again',
    category: 'stuck',
    async run(app) {
      await app.fail('fetchTasks:', 'timeout');
      await app.see('tasks', 'tasks error: timeout');
      await app.click('retry');
      await app.see('tasks', 'loading tasks');
      await app.notSee('tasks', 'tasks error');
      await loaded(app);
      await app.rows('task', ROWS);
      await app.reads('count', '2 of 5 done');
    },
  },
  {
    name: 'a failed read after a save keeps the change, and the next change reads again',
    category: 'stuck',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      await app.land('setDone:1,true', task(1, { done: true }));
      await app.fail('fetchTasks:', 'offline');
      await app.rows('task', shows({ 1: { done: true } }));
      await app.reads('message', 'could not reload: offline');
      await app.reads('saving', '');
      await app.clickNear('task', 'Pay rent', 'done');
      await app.reads('message', '');
      const both = { 1: { done: true }, 3: { done: true } };
      await saved(app, 'setDone:3,true', task(3, { done: true }), server(both));
      await app.rows('task', shows(both));
      await app.reads('count', '4 of 5 done');
    },
  },
  {
    name: 'a declined rename shows the title before, and the task can be renamed again',
    category: 'stuck',
    async run(app) {
      const SOY = { 1: { title: 'Buy soy milk' } };
      await loaded(app);
      await rename(app, 'Buy milk', 'Buy oat milk');
      await app.fail('renameTask:1,Buy oat milk', 'too long');
      await app.rows('task', ROWS);
      await app.reads('message', 'could not rename "Buy milk": too long');
      await rename(app, 'Buy milk', 'Buy soy milk');
      await app.rows('task', shows(SOY));
      await app.reads('message', '');
      await saved(app, 'renameTask:1,Buy soy milk', task(1, SOY[1]), server(SOY));
      await app.rows('task', shows(SOY));
    },
  },

  // Something on the page that did not follow a change
  {
    name: 'the count follows a toggle, a delete and an undo at once',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Pay rent', 'done');
      await app.reads('count', '3 of 5 done');
      await app.clickNear('task', 'Walk the dog', 'delete');
      await app.rows('task', shows({ 2: null, 3: { done: true } }));
      await app.reads('count', '2 of 4 done');
      await app.click('undo');
      await app.rows('task', shows({ 3: { done: true } }));
      await app.reads('count', '3 of 5 done');
      await app.reads('undo', 'Undo (1)');
      await app.inAir('restoreTask:2');
    },
  },
  {
    name: 'a declined toggle puts back the count and what Undo can take back',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      await app.reads('count', '3 of 5 done');
      await app.reads('undo', 'Undo (1)');
      await app.fail('setDone:1,true', 'declined');
      await app.rows('task', ROWS);
      await app.reads('count', '2 of 5 done');
      await app.reads('undo', 'Undo (0)');
    },
  },
  {
    name: 'a deleted row disappears at once, the list is empty when none are left, and undo brings it back',
    category: 'stale',
    async run(app) {
      await loaded(app, [task(3, { done: true })]);
      await app.reads('count', '1 of 1 done');
      await app.clickNear('task', 'Pay rent', 'delete');
      await app.rows('task', []);
      await app.see('tasks', 'no tasks');
      await app.reads('count', '0 of 0 done');
      await app.click('undo');
      await app.rows('task', ['Pay rent (done)']);
      await app.notSee('tasks', 'no tasks');
      await app.reads('count', '1 of 1 done');
    },
  },
  {
    name: 'Undo keeps the five latest changes',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await rename(app, 'Buy milk', 'Buy oat milk');
      await saved(app, 'renameTask:1,Buy oat milk', task(1, OAT[1]), server(OAT));
      await app.reads('undo', 'Undo (1)');
      for (const title of ['Buy oat milk', 'Walk the dog', 'Pay rent', 'Call mum', 'Fix the bike']) {
        await app.clickNear('task', title, 'done');
      }
      await app.rows('task', [
        'Buy oat milk (done)',
        'Walk the dog',
        'Pay rent (done)',
        'Call mum',
        'Fix the bike (done)',
      ]);
      await app.reads('count', '3 of 5 done');
      await app.reads('undo', 'Undo (5)');
      for (let i = 0; i < 5; i++) await app.click('undo');
      await app.rows('task', shows(OAT));
      await app.reads('count', '2 of 5 done');
      await app.reads('undo', 'Undo (0)');
    },
  },
  {
    name: 'the count follows the list read after a save',
    category: 'stale',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      // another device changed the list meanwhile
      const read = server({ 1: { done: true }, 4: { done: false }, 5: null });
      await saved(app, 'setDone:1,true', task(1, { done: true }), read);
      await app.rows('task', ['Buy milk (done)', 'Walk the dog (done)', 'Pay rent', 'Call mum']);
      await app.reads('count', '2 of 4 done');
    },
  },
] satisfies Test[];
