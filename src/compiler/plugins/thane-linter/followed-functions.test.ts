/**
 * A rule about a function follows the function, however it is given: written in the call, by the name of one that the
 * file declares, or called in it, one call deep, in another file too. Each case is a project of its own, checked as
 * `thane check` checks it.
 */
import { describe, expect, test } from 'bun:test';
import { checkExample } from '../../testing/examples.js';

/** The files beside each case */
const MORE = `
// store.ts
import { signal } from 'thane';
export const total = signal(0);
export const more = () => { total(total() + 1); };
export const row = (id: number) => ({ id, open: signal(false) });
export const getUser = async (id: number) => (await fetch('/api/users/' + id)).json() as Promise<{ name: string }>;
export const getTeam = async (id: number, signal: AbortSignal) => (await fetch('/api/teams/' + id, { signal })).json() as Promise<{ name: string }>;
const users = new Map<number, Promise<{ name: string }>>();
export const keptUser = (id: number) => {
  const known = users.get(id) ?? fetch('/api/users/' + id).then((response) => response.json() as Promise<{ name: string }>);
  users.set(id, known);
  return known;
};
`;

/** What the check reports for a component with `setup` and `markup`, below `declared`: each code with its sentence */
const report = async (declared: string, markup = '<p>x</p>', setup = ''): Promise<string[]> => {
  const output =
    await checkExample(`import { mount, defineComponent, signal, computed, linked, effect, action, untrack, when, html } from 'thane';
import { total, more, row, getUser, getTeam, keptUser } from './store.js';
export const kept: unknown[] = [signal, computed, linked, effect, action, untrack, when, total, more, row, getUser, getTeam, keptUser];
export const n = signal(1); export const items = signal([1, 2]);
${declared}
const App = defineComponent(() => { ${setup} return { template: html\`${markup}\` }; });
mount(App, { target: document.getElementById('app')! });
${MORE}`);
  return [...output.matchAll(/ - (?:error|warning) (\w+): (.*)$/gm)].map(([, code, message]) => `${code} ${message}`);
};

const FAILED =
  '${when(user, html`<b>${user()?.name}</b>`, { failed: html`<i>${user.error()?.message}</i>` })}<b>${user.error()?.message}</b>';
const inAnEffect = (written: string, signal = 'n'): string =>
  `THANE435 \`${written}\` writes \`${signal}\` in an effect that reads it, with another value each time: it runs again without end.`;

describe('a function given by its name', () => {
  test('to a computed: what it writes, and what it makes', async () => {
    expect(
      await report(
        'const write = () => { n(2); return n(); }; const make = () => signal(n()); function keep() { n(3); return n(); }',
        '<p>${a()}${b()()}${c()}</p>',
        'const a = computed(write); const b = computed(make); const c = linked(keep);',
      ),
    ).toEqual([
      'THANE418 `n(2)` writes a signal inside the computed `a`, which only works out its value.',
      'THANE432 `signal(n())` makes a signal inside the computed `b`: each run makes it anew, and what was written to it is lost.',
      'THANE418 `n(3)` writes a signal inside the linked signal `c`, which only works out its value.',
    ]);
  }, 60000);

  test('to an effect', async () => {
    expect(await report('const run = () => { n(n() + 1); }; effect(run);')).toEqual([inAnEffect('n(n() + 1)')]);
  }, 60000);

  test('to an action: what it writes after a wait is the action’s', async () => {
    const save =
      'const put = async () => { const answer = await fetch("/s"); n(answer.status); }; const save = action(put);';
    const button = '<button @click=${save()}>Save</button>';
    expect(await report(save, `${button}<p>\${save.error()?.message}</p>`)).toEqual([]);
    expect(await report(save, button)).toEqual([
      'THANE421 `save` is an action whose `error()` nothing reads, so a call of it that fails shows nothing.',
    ]);
    // Called by a handler as well, it writes outside the action
    const called = await report(save, `${button}<p>\${save.error()?.message}</p><button @click=\${put()}>Put</button>`);
    expect(called.map((line) => line.slice(0, 8))).toEqual(['THANE423']);
  }, 60000);
});

describe('a function that is called', () => {
  test('in a computed: what it makes, in the file, in another, and as the callback of a method', async () => {
    const made = (call: string, name: string, what = 'a signal') =>
      `THANE432 \`${call}()\` makes ${what} inside the computed \`${name}\`: each run makes it anew, and what was written to it is lost.`;
    expect(
      await report(
        'const make = () => signal(0); const a = computed(() => make()()); const b = computed(() => items().map((id) => row(id))); const c = computed(() => items().map(row));',
        '<p>${a()}${b().length}${c().length}</p>',
      ),
    ).toEqual([made('make', 'a'), made('row', 'b'), made('row', 'c')]);
  }, 60000);

  test('in an effect: what every run of it writes, in the file and in another', async () => {
    expect(
      await report(
        'const add = () => { n(n() + 1); }; effect(() => { items(); add(); }); effect(() => more());' +
          'effect(() => { if (items().length > 9) add(); }); effect(() => { untrack(() => add()); });' +
          'const once = () => { n(Math.min(n(), 10)); }; effect(() => once());',
      ),
    ).toEqual([inAnEffect('add()'), inAnEffect('more()', 'total')]);
  }, 60000);

  test('in an async computed: a request without the signal, and not one that is kept for the next run', async () => {
    const user = (load: string) => `const user = computed(async (signal) => { void signal; return ${load}; });`;
    expect(await report(user('getUser(n())'), FAILED)).toEqual([
      "THANE424 The `fetch` of `getUser()` in the async computed `user` is not given the run's `signal`: an overtaken run's request goes on.",
    ]);
    expect(await report(user('getTeam(n(), signal)'), FAILED)).toEqual([]);
    expect(await report(user('keptUser(n())'), FAILED)).toEqual([]);
  }, 60000);

  test('in the setup: a value it read once, and not one that it reads on purpose or hands on', async () => {
    expect(
      await report(
        'const read = () => n() * 2; const first = () => untrack(() => n()); const form = () => ({ name: signal(n()), size: () => n() }); const plain = () => { n(); return 7; };',
        '<p>${shown}${once}${made.name()}${made.size()}${seven}</p>',
        'const shown = read(); const once = first(); const made = form(); const seven = plain();',
      ),
    ).toEqual(['THANE417 `shown` was read once from `read()` in setup and will not update.']);
  }, 60000);
});

describe('a value given by its name', () => {
  test('the element of a second mount()', async () => {
    const twice = (more: string) => report(`const Other = defineComponent(() => html\`<p>o</p>\`); ${more}`);
    expect(await twice("const target = document.getElementById('app')!; mount(Other, { target });")).toEqual([
      "THANE411 This `mount()` has the target of the one on line 5, `document.getElementById('app')`, so both components are appended to it.",
    ]);
    expect(
      await twice(
        "const target = document.createElement('div'); const b = document.createElement('div'); mount(Other, { target }); mount(Other, { target: b });",
      ),
    ).toEqual([]);
  }, 60000);

  test('an action as the handler itself', async () => {
    const save = 'const save = action(async () => { await fetch("/s"); });';
    expect(await report(save, '<button @click=${save}>Save</button>')).toEqual([
      'THANE421 `save` is an action whose `error()` nothing reads, so a call of it that fails shows nothing.',
    ]);
    expect(await report(save, '<button @click=${save}>Save</button><p>${save.error()?.message}</p>')).toEqual([]);
  }, 60000);
});
