// Hidden tests: the brief, under adversarial timing. Never shown to an agent. A failure is counted as a defect
// of the test's category.
import type { App, Test } from '../../harness/app.ts';
import {
  ANN,
  BOB,
  NAMES,
  PEOPLE,
  holds,
  listed,
  noMessage,
  picked,
  refused,
  renamed,
  saving,
  took,
} from './fixtures.ts';

const ANN_SMITH = { ...ANN, name: 'Ann Smith' };
/** the list answers, and so does the profile if the app asked for it again: the server has not changed it */
const relisted = async (app: App, people: typeof PEOPLE, profile: typeof ANN): Promise<void> => {
  await app.land('fetchPeople:', people);
  await app.landIfAsked(`fetchPerson:${profile.id}`, profile);
};
/** Ann's profile edited to Ann Smith, and the save of it in the air */
const savingAnnSmith = async (app: App): Promise<void> => {
  await picked(app);
  await app.type('name', 'Ann Smith');
  await app.click('save');
  await app.inAir(saving(1, 'Ann Smith', 'ann@example.com'));
};

export default [
  // What was typed, replaced when the list is read again
  {
    name: 'what is typed stays when a refresh answers',
    category: 'wiped',
    async run(app) {
      await picked(app);
      await app.type('name', 'Ann Smith');
      await app.click('refresh');
      await relisted(app, PEOPLE, ANN);
      await holds(app, 'Ann Smith', 'ann@example.com');
      await app.reads('changes', 'unsaved changes');
      await app.enabled('save', true);
    },
  },
  {
    name: 'what is typed stays when a refresh brings another name for the person',
    category: 'wiped',
    async run(app) {
      await picked(app);
      await app.type('email', 'ann.lee@example.com');
      await app.click('refresh');
      await relisted(app, renamed(1, 'Ann Other'), ANN);
      await app.rows('person', ['Ann Other', 'Bob Stone', 'Cy Park']);
      await holds(app, 'Ann Lee', 'ann.lee@example.com');
      await app.reads('changes', 'unsaved changes');
    },
  },
  {
    name: 'what is typed after a save stays when the list read after it answers',
    category: 'wiped',
    async run(app) {
      await savingAnnSmith(app);
      await app.land(saving(1, 'Ann Smith', 'ann@example.com'), took(ANN_SMITH));
      await app.inAir('fetchPeople:');
      await app.type('email', 'ann.smith@example.com');
      await relisted(app, renamed(1, 'Ann Smith'), ANN_SMITH);
      await holds(app, 'Ann Smith', 'ann.smith@example.com');
      await app.reads('changes', 'unsaved changes');
      await app.rows('person', ['Ann Smith', 'Bob Stone', 'Cy Park']);
    },
  },
  {
    name: 'what is typed stays when a refresh asked before the profile arrived answers',
    category: 'wiped',
    async run(app) {
      await listed(app);
      await app.clickText('person', 'Ann Lee');
      await app.click('refresh');
      await app.land('fetchPerson:1', ANN);
      await app.type('name', 'Ann Smith');
      await relisted(app, PEOPLE, ANN);
      await holds(app, 'Ann Smith', 'ann@example.com');
      await app.reads('changes', 'unsaved changes');
    },
  },
  {
    name: "what is typed for the next person stays when the earlier person's save and the list answer",
    category: 'wiped',
    async run(app) {
      await savingAnnSmith(app);
      await app.clickText('person', 'Bob Stone');
      await app.land('fetchPerson:2', BOB);
      await app.type('name', 'Bob Stoner');
      await app.land(saving(1, 'Ann Smith', 'ann@example.com'), took(ANN_SMITH));
      await holds(app, 'Bob Stoner', 'bob@example.com');
      await relisted(app, renamed(1, 'Ann Smith'), BOB);
      await app.rows('person', ['Ann Smith', 'Bob Stone', 'Cy Park']);
      await holds(app, 'Bob Stoner', 'bob@example.com');
      await app.reads('changes', 'unsaved changes');
    },
  },

  // An answer that arrives after another person was picked
  {
    name: 'a profile that answers after another person was picked never shows',
    category: 'race',
    async run(app) {
      await listed(app);
      await app.clickText('person', 'Ann Lee');
      await app.clickText('person', 'Bob Stone');
      await app.land('fetchPerson:2', BOB);
      await holds(app, 'Bob Stone', 'bob@example.com');
      await app.land('fetchPerson:1', ANN);
      await holds(app, 'Bob Stone', 'bob@example.com');
      await app.attribute('person', 'Bob Stone', 'aria-current', 'true');
      await app.countWith('person', 'aria-current', 'true', 1);
    },
  },
  {
    name: 'an earlier pick answering first does not show while the last pick loads',
    category: 'race',
    async run(app) {
      await listed(app);
      await app.clickText('person', 'Ann Lee');
      await app.clickText('person', 'Bob Stone');
      await app.land('fetchPerson:1', ANN);
      await app.see('profile', 'loading profile');
      await app.gone('name');
      await app.land('fetchPerson:2', BOB);
      await holds(app, 'Bob Stone', 'bob@example.com');
    },
  },
  {
    name: 'picking the first person back drops the answer of the one between',
    category: 'race',
    async run(app) {
      await listed(app);
      await app.clickText('person', 'Ann Lee');
      await app.clickText('person', 'Bob Stone');
      await app.clickText('person', 'Ann Lee');
      await app.land('fetchPerson:2', BOB);
      await app.see('profile', 'loading profile');
      await app.gone('name');
      await app.land('fetchPerson:1', ANN);
      await holds(app, 'Ann Lee', 'ann@example.com');
      await app.attribute('person', 'Ann Lee', 'aria-current', 'true');
    },
  },
  {
    name: 'a save that is taken after another person was picked leaves their form alone',
    category: 'race',
    async run(app) {
      await savingAnnSmith(app);
      await app.clickText('person', 'Bob Stone');
      await app.land('fetchPerson:2', BOB);
      await app.land(saving(1, 'Ann Smith', 'ann@example.com'), took(ANN_SMITH));
      await holds(app, 'Bob Stone', 'bob@example.com');
      await app.reads('status', '');
      await app.reads('changes', 'no unsaved changes');
      await app.land('fetchPeople:', renamed(1, 'Ann Smith'));
      await app.rows('person', ['Ann Smith', 'Bob Stone', 'Cy Park']);
      await app.attribute('person', 'Bob Stone', 'aria-current', 'true');
    },
  },
  {
    name: 'a save that fails or is refused after another person was picked shows nothing on their form',
    category: 'race',
    async run(app) {
      await savingAnnSmith(app);
      await app.clickText('person', 'Bob Stone');
      await app.land('fetchPerson:2', BOB);
      await app.fail(saving(1, 'Ann Smith', 'ann@example.com'), 'offline');
      await app.reads('status', '');
      await app.clickText('person', 'Ann Lee');
      await app.land('fetchPerson:1', ANN);
      await app.type('email', 'bob@example.com');
      await app.click('save');
      await app.clickText('person', 'Bob Stone');
      await app.land('fetchPerson:2', BOB);
      await app.land(saving(1, 'Ann Lee', 'bob@example.com'), refused({ email: 'email is taken' }));
      await noMessage(app, 'email');
      await app.reads('status', '');
      await holds(app, 'Bob Stone', 'bob@example.com');
    },
  },
  {
    name: "two people's saves answering out of order leave the form with the last one's answer",
    category: 'race',
    async run(app) {
      await savingAnnSmith(app);
      await app.clickText('person', 'Bob Stone');
      await app.land('fetchPerson:2', BOB);
      await app.type('email', 'Bob@Example.com');
      await app.click('save');
      await app.land(saving(2, 'Bob Stone', 'Bob@Example.com'), took(BOB));
      await holds(app, 'Bob Stone', 'bob@example.com');
      await app.reads('status', 'saved');
      await app.land(saving(1, 'Ann Smith', 'ann@example.com'), took(ANN_SMITH));
      await holds(app, 'Bob Stone', 'bob@example.com');
      await app.reads('status', 'saved');
      await app.reads('changes', 'no unsaved changes');
      await app.land('fetchPeople:', renamed(1, 'Ann Smith'));
      await app.rows('person', ['Ann Smith', 'Bob Stone', 'Cy Park']);
    },
  },

  // A failure the page does not get out of
  {
    name: 'a failed save keeps what was typed, and Save works again',
    category: 'stuck',
    async run(app) {
      await savingAnnSmith(app);
      await app.enabled('name', false);
      await app.enabled('save', false);
      await app.fail(saving(1, 'Ann Smith', 'ann@example.com'), 'offline');
      await holds(app, 'Ann Smith', 'ann@example.com');
      await app.reads('status', 'could not save: offline');
      await app.reads('changes', 'unsaved changes');
      await app.enabled('name', true);
      await app.enabled('save', true);
      await app.click('save');
      await app.reads('status', 'saving');
      await app.land(saving(1, 'Ann Smith', 'ann@example.com'), took(ANN_SMITH));
      await app.reads('status', 'saved');
      await app.reads('changes', 'no unsaved changes');
    },
  },
  {
    name: 'a failed profile can be asked for again',
    category: 'stuck',
    async run(app) {
      await listed(app);
      await app.clickText('person', 'Ann Lee');
      await app.fail('fetchPerson:1', 'timeout');
      await app.see('profile', 'profile error: timeout');
      await app.click('retry-profile');
      await app.see('profile', 'loading profile');
      await app.notSee('profile', 'profile error');
      await app.land('fetchPerson:1', ANN);
      await holds(app, 'Ann Lee', 'ann@example.com');
    },
  },
  {
    name: 'after a failed profile another person can be picked and edited',
    category: 'stuck',
    async run(app) {
      await listed(app);
      await app.clickText('person', 'Ann Lee');
      await app.fail('fetchPerson:1', 'timeout');
      await app.clickText('person', 'Bob Stone');
      await app.see('profile', 'loading profile');
      await app.notSee('profile', 'profile error');
      await app.land('fetchPerson:2', BOB);
      await app.type('name', 'Bob Stoner');
      await app.enabled('save', true);
      await app.reads('status', '');
    },
  },
  {
    name: 'a failed first list can be asked for again',
    category: 'stuck',
    async run(app) {
      await app.fail('fetchPeople:', 'timeout');
      await app.see('people', 'people error: timeout');
      await app.click('retry-people');
      await app.see('people', 'loading people');
      await app.notSee('people', 'people error');
      await listed(app);
      await app.rows('person', NAMES);
    },
  },
  {
    name: 'a failed refresh keeps the rows and the form, and the next refresh works',
    category: 'stuck',
    async run(app) {
      await picked(app);
      await app.type('name', 'Ann Smith');
      await app.click('refresh');
      await app.fail('fetchPeople:', 'offline');
      await app.rows('person', NAMES);
      await app.see('people', 'could not refresh: offline');
      await holds(app, 'Ann Smith', 'ann@example.com');
      await app.click('refresh');
      await app.notSee('people', 'could not refresh');
      await app.land('fetchPeople:', renamed(3, 'Cy Parker'));
      await app.rows('person', ['Ann Lee', 'Bob Stone', 'Cy Parker']);
    },
  },
  {
    name: "a save in the air for one person does not hold up the next person's form",
    category: 'stuck',
    async run(app) {
      await savingAnnSmith(app);
      await app.clickText('person', 'Bob Stone');
      await app.land('fetchPerson:2', BOB);
      await app.reads('status', '');
      await app.enabled('name', true);
      await app.enabled('reset', true);
      await app.type('name', 'Bob Stoner');
      await app.enabled('save', true);
      await app.click('save');
      await app.reads('status', 'saving');
      await app.inAir(saving(2, 'Bob Stoner', 'bob@example.com'));
    },
  },
  {
    name: 'after a refused save, editing the refused field lets the profile be saved',
    category: 'stuck',
    async run(app) {
      await picked(app);
      await app.type('email', 'bob@example.com');
      await app.click('save');
      await app.land(saving(1, 'Ann Lee', 'bob@example.com'), refused({ email: 'email is taken' }));
      await app.reads('email-message', 'email is taken');
      await app.enabled('save', false);
      await app.enabled('email', true);
      await app.type('email', 'ann.lee@example.com');
      await noMessage(app, 'email');
      await app.enabled('save', true);
      await app.click('save');
      await app.land(saving(1, 'Ann Lee', 'ann.lee@example.com'), took({ ...ANN, email: 'ann.lee@example.com' }));
      await app.reads('status', 'saved');
    },
  },

  // Something on the page that did not follow a change
  {
    name: 'the unsaved mark and Save follow the fields: typed back is no change',
    category: 'stale',
    async run(app) {
      await picked(app);
      await app.type('name', 'Ann Smith');
      await app.reads('changes', 'unsaved changes');
      await app.enabled('save', true);
      await app.type('name', 'Ann Lee');
      await app.reads('changes', 'no unsaved changes');
      await app.enabled('save', false);
    },
  },
  {
    name: 'the email is checked as it is typed, and Save follows it',
    category: 'stale',
    async run(app) {
      await picked(app);
      await app.type('email', 'ann@');
      await app.reads('email-message', 'email is not valid');
      await app.enabled('save', false);
      await app.type('email', 'ann @example.com');
      await app.reads('email-message', 'email is not valid');
      await app.type('email', 'ann@example.org');
      await noMessage(app, 'email');
      await app.enabled('save', true);
      await app.type('email', ' ');
      await app.reads('email-message', 'email is required');
      await app.enabled('save', false);
      await noMessage(app, 'name');
    },
  },
  {
    name: "after a save the form holds the server's answer, and nothing is unsaved",
    category: 'stale',
    async run(app) {
      await picked(app);
      await app.type('name', ' ann smith ');
      await app.click('save');
      await app.land(saving(1, ' ann smith ', 'ann@example.com'), took(ANN_SMITH));
      await holds(app, 'Ann Smith', 'ann@example.com');
      await app.reads('changes', 'no unsaved changes');
      await app.reads('status', 'saved');
      await app.enabled('save', false);
    },
  },
  {
    name: 'what was saved is what the unsaved mark and reset go back to',
    category: 'stale',
    async run(app) {
      await savingAnnSmith(app);
      await app.land(saving(1, 'Ann Smith', 'ann@example.com'), took(ANN_SMITH));
      await app.type('name', 'Ann Lee');
      await app.reads('changes', 'unsaved changes');
      await app.reads('status', '');
      await app.enabled('save', true);
      await app.click('reset');
      await holds(app, 'Ann Smith', 'ann@example.com');
      await app.reads('changes', 'no unsaved changes');
    },
  },
  {
    name: "a server's message stays until its own field is edited",
    category: 'stale',
    async run(app) {
      await picked(app);
      await app.type('email', 'bob@example.com');
      await app.click('save');
      await app.land(saving(1, 'Ann Lee', 'bob@example.com'), refused({ email: 'email is taken' }));
      await holds(app, 'Ann Lee', 'bob@example.com');
      await app.reads('email-message', 'email is taken');
      await app.reads('status', 'please fix the marked fields');
      await app.type('name', 'Ann Smith');
      await app.reads('email-message', 'email is taken');
      await app.enabled('save', false);
      await app.type('email', 'ann.smith@example.com');
      await noMessage(app, 'email');
      await app.enabled('save', true);
    },
  },
  {
    name: "reset clears the server's messages and the unsaved mark",
    category: 'stale',
    async run(app) {
      await picked(app);
      await app.type('name', 'Bob Stone');
      await app.click('save');
      await app.land(saving(1, 'Bob Stone', 'ann@example.com'), refused({ name: 'name is taken' }));
      await app.reads('name-message', 'name is taken');
      await app.click('reset');
      await holds(app, 'Ann Lee', 'ann@example.com');
      await noMessage(app, 'name');
      await app.reads('changes', 'no unsaved changes');
      await app.reads('status', '');
      await app.enabled('save', false);
    },
  },
  {
    name: 'the picked row follows each pick and stays through a refresh',
    category: 'stale',
    async run(app) {
      await picked(app);
      await app.attribute('person', 'Ann Lee', 'aria-current', 'true');
      await app.clickText('person', 'Bob Stone');
      await app.attribute('person', 'Bob Stone', 'aria-current', 'true');
      await app.countWith('person', 'aria-current', 'true', 1);
      await app.click('refresh');
      await app.land('fetchPeople:', renamed(2, 'Bob Stoner'));
      await app.attribute('person', 'Bob Stoner', 'aria-current', 'true');
      await app.countWith('person', 'aria-current', 'true', 1);
    },
  },
] satisfies Test[];
