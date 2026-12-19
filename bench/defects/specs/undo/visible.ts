// Visible tests: the agent sees and runs these. They cover part of the brief.
import type { Test } from '../../harness/app.ts';
import { ROWS, TASKS, loaded, server, task } from './fixtures.ts';

export default [
  {
    name: 'on load: the tasks load',
    async run(app) {
      await app.see('tasks', 'loading tasks');
      await app.reads('count', '0 of 0 done');
      await app.reads('undo', 'Undo (0)');
      await loaded(app);
      await app.rows('task', ROWS);
      await app.reads('count', '2 of 5 done');
      await app.reads('saving', '');
      await app.reads('message', '');
    },
  },
  {
    name: 'a toggle shows at once, is saved, and can be undone',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'done');
      await app.rows('task', ['Buy milk (done)', 'Walk the dog (done)', 'Pay rent', 'Call mum (done)', 'Fix the bike']);
      await app.reads('count', '3 of 5 done');
      await app.reads('saving', 'saving');
      await app.reads('undo', 'Undo (1)');
      await app.land('setDone:1,true', task(1, { done: true }));
      await app.inAir('fetchTasks:');
      await app.land('fetchTasks:', server({ 1: { done: true } }));
      await app.reads('saving', '');
      await app.click('undo');
      await app.rows('task', ROWS);
      await app.reads('count', '2 of 5 done');
      await app.reads('undo', 'Undo (0)');
      await app.land('setDone:1,false', task(1));
      await app.land('fetchTasks:', TASKS);
      await app.rows('task', ROWS);
      await app.reads('saving', '');
    },
  },
  {
    name: 'a rename shows at once and is saved',
    async run(app) {
      await loaded(app);
      await app.clickNear('task', 'Buy milk', 'edit');
      await app.reads('title-input', '');
      await app.type('title-input', 'Buy oat milk');
      await app.click('save');
      await app.gone('title-input');
      await app.rows('task', ['Buy oat milk', 'Walk the dog (done)', 'Pay rent', 'Call mum (done)', 'Fix the bike']);
      await app.inAir('renameTask:1,Buy oat milk');
      await app.land('renameTask:1,Buy oat milk', task(1, { title: 'Buy oat milk' }));
      await app.land('fetchTasks:', server({ 1: { title: 'Buy oat milk' } }));
      await app.rows('task', ['Buy oat milk', 'Walk the dog (done)', 'Pay rent', 'Call mum (done)', 'Fix the bike']);
    },
  },
  {
    name: 'a failing first load shows its message',
    async run(app) {
      await app.fail('fetchTasks:', 'timeout');
      await app.see('tasks', 'tasks error: timeout');
      await app.reads('count', '0 of 0 done');
    },
  },
] satisfies Test[];
