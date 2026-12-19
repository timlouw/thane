// Visible tests: the agent sees and runs these. They cover part of the brief.
import type { Test } from '../../harness/app.ts';
import { ANN, NAMES, holds, listed, picked, renamed, saving, took } from './fixtures.ts';

export default [
  {
    name: 'on load: the people load, and no one is picked',
    async run(app) {
      await app.see('people', 'loading people');
      await app.see('profile', 'pick a person');
      await listed(app);
      await app.rows('person', NAMES);
      await app.see('profile', 'pick a person');
    },
  },
  {
    name: 'picking a person loads their profile into the form',
    async run(app) {
      await listed(app);
      await app.clickText('person', 'Ann Lee');
      await app.see('profile', 'loading profile');
      await app.attribute('person', 'Ann Lee', 'aria-current', 'true');
      await app.land('fetchPerson:1', ANN);
      await holds(app, 'Ann Lee', 'ann@example.com');
      await app.reads('changes', 'no unsaved changes');
      await app.enabled('save', false);
    },
  },
  {
    name: 'an edit is saved, and the list shows the new name',
    async run(app) {
      await picked(app);
      await app.type('name', 'Ann Smith');
      await app.reads('changes', 'unsaved changes');
      await app.click('save');
      await app.reads('status', 'saving');
      await app.land(saving(1, 'Ann Smith', 'ann@example.com'), took({ ...ANN, name: 'Ann Smith' }));
      await app.reads('status', 'saved');
      await app.reads('changes', 'no unsaved changes');
      await app.land('fetchPeople:', renamed(1, 'Ann Smith'));
      await app.rows('person', ['Ann Smith', 'Bob Stone', 'Cy Park']);
    },
  },
  {
    name: 'an empty name is required, and Save is disabled',
    async run(app) {
      await picked(app);
      await app.type('name', '');
      await app.reads('name-message', 'name is required');
      await app.enabled('save', false);
    },
  },
] satisfies Test[];
