/**
 * Code that type-checks and builds a page which is wrong without a word: a template that is a value, a signal
 * without its call where any value is taken, a value changed in place, a value read once, a failure nobody sees.
 *
 * Each case is written twice: as it is refused, with the code that refuses it, and as its fix has it, which is
 * checked with nothing reported. All of them are the files of one app, checked once as `thane check` checks it.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import { checkFiles } from './examples.js';

interface Case {
  /** What the file has before its component */
  before?: string;
  setup?: string;
  template: string;
}

interface Pair {
  what: string;
  /** What is reported: each line as `code` and the text its message starts with */
  reports: string[];
  wrong: Case;
  right: Case;
}

const HEAD = `import { action, computed, defineComponent, effect, html, linked, onCleanup, repeat, signal, untrack, when } from 'thane';
import { Card } from './card.js';
import { api, picked, shownTodos, todos, watchTodos, type Todo } from './store.js';
export const used = [Card, action, computed, effect, linked, onCleanup, repeat, signal, untrack, when, api, picked, shownTodos, todos, watchTodos];
export type Used = Todo;
`;

const CARD = `import { defineComponent, html } from 'thane';
export const Card = defineComponent<{ name: string }>(({ props }) => html\`<b>\${props.name}</b>\`);
`;

const STORE = `import { computed, signal } from 'thane';
export interface Todo { id: number; title: string; done: boolean; tags: string[] }
export const api = {
  save: (what: unknown): Promise<void> => Promise.resolve(void what),
  todos: (id: number, signal: AbortSignal): Promise<Todo[]> => Promise.resolve(void [id, signal] ?? []),
};
export const todos = signal<Todo[]>([]);
export const picked = signal(new Set<number>());
export const shownTodos = computed(() => todos().filter((todo) => !todo.done));
export const watchTodos = (told: () => void): (() => void) => () => told();
`;

const TODO = "{ id: 1, title: 'a', done: false, tags: [] }";
const A_AND_B = 'const A = html`<p>a</p>`;\nconst B = html`<p>b</p>`;';
const PLACE = 'when(todos().length > 0, A, B)';

const TEMPLATES: Pair[] = [
  {
    what: 'a computed that gives one of two templates',
    reports: ['THANE403 `${body()}` gives a template when the code runs'],
    wrong: {
      before: A_AND_B,
      setup: 'const body = computed(() => (todos().length > 0 ? A : B));',
      template: '${body()}',
    },
    right: { before: A_AND_B, template: `\${${PLACE}}` },
  },
  {
    what: 'a function that gives a directive, or a component',
    reports: [
      'THANE403 `${panel()}` gives a template when the code runs',
      'THANE403 `${card()}` gives a template when the code runs',
    ],
    wrong: {
      before: A_AND_B,
      setup: `const panel = () => ${PLACE};\nconst card = () => Card({ name: 'a' });`,
      template: '${panel()}<i>${card()}</i>',
    },
    right: { before: A_AND_B, template: `\${${PLACE}}<i>\${Card({ name: 'a' })}</i>` },
  },
  {
    what: 'a component that is made in the setup, and a template of an object',
    reports: [
      'THANE403 `${card}` gives a template when the code runs',
      'THANE403 `${tabs.a}` gives a template when the code runs',
    ],
    wrong: {
      before: A_AND_B,
      setup: "const card = Card({ name: 'a' });\nconst tabs = { a: A, b: B };",
      template: '<p>${card}</p><p>${tabs.a}</p>',
    },
    right: { before: A_AND_B, template: "<p>${Card({ name: 'a' })}</p><div>${A}</div>" },
  },
  {
    what: 'a row that is a function of the file, and one that is a directive',
    reports: [
      'THANE007 The row `row(todo)` is a call of a function',
      'THANE007 A `repeat()` row is only a directive',
      'THANE403 The template',
    ],
    wrong: {
      before: 'const row = (todo: Todo) => html`<li>${todo.title}</li>`;',
      template:
        '<ul>${repeat(todos(), (todo) => row(todo))}</ul>' +
        '<ul>${repeat(todos(), (todo) => when(todo.done, html`<li>${todo.title}</li>`))}</ul>',
    },
    right: {
      template:
        '<ul>${repeat(todos(), (todo) => html`<li>${todo.title}</li>`)}</ul>' +
        '<ul>${repeat(todos().filter((todo) => todo.done), (todo) => html`<li>${todo.title}</li>`)}</ul>',
    },
  },
];

const SIGNALS: Pair[] = [
  {
    what: 'a condition that asks a signal itself',
    reports: [
      'THANE414 `todos` is asked whether it is truthy without its call',
      'THANE414 `open` is asked whether it is truthy without its call',
      'THANE414 `open` is asked whether it is truthy without its call',
    ],
    wrong: {
      setup:
        'const open = signal(false);\nconst none = computed(() => !todos);\n' +
        'const toggle = () => {\n  if (open) open(false);\n};',
      template: '<button @click=${toggle} disabled=${none()} hidden=${!open}>x</button>',
    },
    right: {
      setup:
        'const open = signal(false);\nconst none = computed(() => !todos().length);\n' +
        'const toggle = () => {\n  if (open()) open(false);\n};',
      template: '<button @click=${toggle} disabled=${none()} hidden=${!open()}>x</button>',
    },
  },
  {
    what: 'a text and a request that are given a signal itself',
    reports: [
      'THANE414 `name` is put into a text without its call',
      'THANE414 `name` is put into a text without its call',
      'THANE414 `name` is given to `JSON.stringify` without its call',
      'THANE414 `todos` is given to `JSON.stringify` without its call',
    ],
    wrong: {
      setup:
        "const name = signal('');\nconst url = computed(() => `/api?q=${name}`);\nconst title = computed(() => 'Q: ' + name);\n" +
        'const send = () => void api.save(JSON.stringify({ name, list: [todos] }));',
      template: '<a href=${url()} title=${title()} @click=${send}>x</a>',
    },
    right: {
      setup:
        "const name = signal('');\nconst url = computed(() => `/api?q=${name()}`);\nconst title = computed(() => 'Q: ' + name());\n" +
        'const send = () => void api.save(JSON.stringify({ name: name(), list: [todos()] }));',
      template: '<a href=${url()} title=${title()} @click=${send}>x</a>',
    },
  },
];

const IN_PLACE: Pair[] = [
  {
    what: 'an array that is sorted, and one that is added to and written back',
    reports: [
      'THANE434 `todos().sort((a, b) => a.id - b.id)` changes in place what `todos` holds',
      'THANE434 `next.push(todo)` changes in place what `todos` holds',
    ],
    wrong: {
      setup:
        'const sorted = computed(() => todos().sort((a, b) => a.id - b.id));\n' +
        'const add = (todo: Todo) => {\n  const next = todos();\n  next.push(todo);\n  todos(next);\n};',
      template: `<p @click=\${add(${TODO})}>\${sorted().length}</p>`,
    },
    right: {
      setup:
        'const sorted = computed(() => [...todos()].sort((a, b) => a.id - b.id));\n' +
        'const add = (todo: Todo) => {\n  const next = [...todos()];\n  next.push(todo);\n  todos(next);\n};',
      template: `<p @click=\${add(${TODO})}>\${sorted().length}</p>`,
    },
  },
  {
    what: 'an item: found in a copy, in a loop, in a callback, and given to a function of the file by a row',
    reports: [
      'THANE434 `found.done = true` changes in place something in what `todos` holds',
      'THANE434 `todo.done = true` changes in place something in what `todos` holds',
      "THANE434 `one.tags.push('x')` changes in place something in what `todos` holds",
      'THANE434 `row.done = !row.done` changes in place something in what `todos` holds',
    ],
    wrong: {
      setup:
        'const all = (id: number) => {\n  const next = [...todos()];\n  const found = next.find((one) => one.id === id);\n' +
        '  if (found) found.done = true;\n  for (const todo of todos()) todo.done = true;\n' +
        "  todos().forEach((one) => one.tags.push('x'));\n  todos(next);\n};\n" +
        'const toggle = (row: Todo) => {\n  row.done = !row.done;\n  todos([...todos()]);\n};',
      template:
        '<ul @click=${all(1)}>${repeat(todos(), (todo) => html`<li @click=${toggle(todo)}>${todo.title}</li>`)}</ul>',
    },
    right: {
      setup:
        'const all = () => todos(todos().map((one) => ({ ...one, done: true, tags: [...one.tags, "x"] })));\n' +
        'const toggle = (row: Todo) => todos(todos().map((one) => (one === row ? { ...one, done: !one.done } : one)));',
      template:
        '<ul @click=${all}>${repeat(todos(), (todo) => html`<li @click=${toggle(todo)}>${todo.title}</li>`)}</ul>',
    },
  },
  {
    what: 'a set, an object, and what a computed holds',
    reports: [
      'THANE434 `next.add(1)` changes in place what `picked` holds',
      "THANE434 `user().name = 'b'` changes in place what `user` holds",
      'THANE434 `user().visits++` changes in place what `user` holds',
      'THANE434 `shownTodos().reverse()` changes in place what `shownTodos` holds',
    ],
    wrong: {
      setup:
        "const user = signal({ name: 'a', visits: 0 });\n" +
        "const go = () => {\n  const next = picked();\n  next.add(1);\n  picked(next);\n  user().name = 'b';\n  user().visits++;\n};\n" +
        'const last = computed(() => shownTodos().reverse()[0]);',
      template: '<p @click=${go}>${user().name} ${last()?.title}</p>',
    },
    right: {
      setup:
        "const user = signal({ name: 'a', visits: 0 });\n" +
        "const go = () => {\n  const next = new Set(picked());\n  next.add(1);\n  picked(next);\n  user({ ...user(), name: 'b', visits: user().visits + 1 });\n};\n" +
        'const last = computed(() => [...shownTodos()].reverse()[0]);',
      template: '<p @click=${go}>${user().name} ${last()?.title}</p>',
    },
  },
];

const READ_ONCE: Pair[] = [
  {
    what: 'a value of the setup that a computed, a linked signal or an effect works with',
    reports: [
      'THANE417 `first` was read once from `todos()` in setup, so this `computed` will not run again',
      'THANE417 `first` was read once from `todos()` in setup, so this `linked` will not run again',
      'THANE417 `first` was read once from `todos()` in setup, so this effect will not run again',
    ],
    wrong: {
      setup:
        'const first = todos()[0]?.id ?? 0;\nconst next = computed(() => first + 1);\nconst draft = linked(() => String(first));\n' +
        'effect(() => {\n  document.title = `Todo ${first}`;\n});',
      template: '<p>${next()} ${draft()}</p>',
    },
    right: {
      setup:
        'const first = computed(() => todos()[0]?.id ?? 0);\nconst next = computed(() => first() + 1);\nconst draft = linked(() => String(first()));\n' +
        'effect(() => {\n  document.title = `Todo ${first()}`;\n});\n' +
        // Against what it was at first, and read once on purpose
        'const start = todos().length;\nconst added = computed(() => todos().length - start + todos()[0]!.id * 0);\n' +
        'const once = untrack(() => todos().length);\nconst since = computed(() => shownTodos().length - once);',
      template: '<p>${next()} ${draft()} ${added()} ${since()}</p>',
    },
  },
  {
    what: 'a plain variable that a handler changes',
    reports: ['THANE417 `count` is a plain variable that changes after the template has read it'],
    wrong: { setup: 'let count = 0;', template: '<p @click=${() => { count++; }}>${count}</p>' },
    right: {
      setup: 'const count = signal(0);\nlet clicks = 0;',
      // A variable no template reads, and one that a branch reads each time it is shown
      template:
        '<p @click=${() => { clicks++; count(count() + 1); }}>${count()}</p>${when(count() > 1, html`<i>${clicks}</i>`)}',
    },
  },
];

const ENDLESS: Pair[] = [
  {
    what: 'an effect that writes what it reads, with another value each time',
    reports: [
      'THANE435 `clicks(clicks() + 1)` writes `clicks` in an effect that reads it',
      'THANE435 `todos(todos().filter((todo) => !todo.do…` writes `todos` in an effect that reads it',
      'THANE435 `open(!open())` writes `open` in an effect that reads it',
    ],
    wrong: {
      setup:
        'const clicks = signal(0);\nconst open = signal(false);\n' +
        'effect(() => {\n  picked();\n  clicks(clicks() + 1);\n});\n' +
        'effect(() => todos(todos().filter((todo) => !todo.done)));\n' +
        'effect(() => {\n  try {\n    open(!open());\n  } finally {\n    picked();\n  }\n});',
      template: '<p>${clicks()} ${open() ? 1 : 2}</p>',
    },
    right: {
      setup:
        'const clicks = signal(0);\nconst open = signal(false);\n' +
        'effect(() => {\n  picked();\n  clicks(untrack(() => clicks()) + 1);\n});\n' +
        // These come to rest: a limit, a condition, and one that leaves first
        'effect(() => clicks(Math.min(clicks(), 10)));\n' +
        'effect(() => {\n  if (clicks() > 5) clicks(clicks() - 1);\n});\n' +
        'effect(() => {\n  if (!open()) return;\n  open(!open());\n});\n' +
        'const add = () => clicks(clicks() + 1);',
      template: '<p @click=${add}>${clicks()} ${open() ? 1 : 2}</p>',
    },
  },
];

const FAILURES: Pair[] = [
  {
    what: 'an action whose failure a `catch` waits for, or only logs',
    reports: [
      'THANE421 `save()` never rejects, so this `catch` never runs',
      'THANE421 `quiet` is an action whose `error()` nothing reads',
    ],
    wrong: {
      setup:
        "const said = signal('');\nconst save = action(async () => api.save(1));\n" +
        "const both = action(async () => {\n  try {\n    await save();\n    said('Saved');\n  } catch {\n    said('Not saved');\n  }\n});\n" +
        'const quiet = action(async () => {\n  try {\n    await api.save(2);\n  } catch (error) {\n    console.error(error);\n  }\n});',
      template:
        '<p @click=${both()}>${said()} ${save.error()?.message} ${both.error()?.message}</p><i @click=${quiet()}>x</i>',
    },
    right: {
      setup:
        "const said = signal('');\nconst save = action(async () => api.save(1));\n" +
        "const both = action(async () => {\n  if (await save()) said('Saved');\n  else said('Not saved');\n});\n" +
        // What may throw before the call is what the `catch` is for
        "const read = action(async () => {\n  try {\n    JSON.parse(said());\n    await save();\n  } catch {\n    said('No JSON');\n  }\n});",
      template: '<p @click=${both()}>${said()} ${save.error()?.message}</p><i @click=${read()}>x</i>',
    },
  },
  {
    what: 'a load that fails, shown through a computed or a function',
    reports: [
      'THANE420 `list` is shown in a template, and nothing shows that it failed',
      'THANE420 `other` is shown in a template, and nothing shows that it failed',
    ],
    wrong: {
      setup:
        'const list = computed(async (signal) => api.todos(1, signal));\nconst rows = computed(() => list() ?? []);\n' +
        'const other = computed(async (signal) => api.todos(2, signal));\nconst count = () => other()?.length ?? 0;',
      template: '<p>${rows().length} ${count()}</p>',
    },
    right: {
      setup:
        'const list = computed(async (signal) => api.todos(1, signal));\nconst rows = computed(() => list() ?? []);\n' +
        // Read by a handler alone, it is not shown
        'const other = computed(async (signal) => api.todos(2, signal));\nconst log = () => console.log(other()?.length);',
      template: '<p @click=${log}>${rows().length} ${list.error()?.message}</p>',
    },
  },
  {
    what: 'an optimistic value worked out through a name',
    reports: [
      'THANE430 `list.optimistic()` is worked out from `list()` through `next`',
      'THANE430 `list.optimistic()` is worked out from `list()` through `rows()`',
    ],
    wrong: {
      setup:
        'const list = computed(async (signal) => api.todos(1, signal));\nconst rows = computed(() => list() ?? []);\n' +
        'const save = action(async (id: number) => {\n  const next = (list() ?? []).filter((one) => one.id !== id);\n' +
        '  list.optimistic(next);\n  list.optimistic(rows().filter((one) => one.id !== id));\n  await api.save(id);\n});',
      template: '<p @click=${save(1)}>${rows().length} ${list.error()?.message} ${save.error()?.message}</p>',
    },
    right: {
      setup:
        'const list = computed(async (signal) => api.todos(1, signal));\nconst rows = computed(() => list() ?? []);\n' +
        'const save = action(async (id: number) => {\n  const done = !rows()[0]?.done;\n' +
        '  list.optimistic((shown) => (shown ?? []).map((one) => (one.id === id ? { ...one, done } : one)));\n  await api.save(done);\n});',
      template: '<p @click=${save(1)}>${rows().length} ${list.error()?.message} ${save.error()?.message}</p>',
    },
  },
  {
    what: 'an undo that writes back what was read before the wait',
    reports: ['THANE422 `todos(before)` writes `todos` from `before`, which was read before the `await`'],
    wrong: {
      setup:
        'const remove = action(async (id: number) => {\n  const before = todos();\n  todos(before.filter((one) => one.id !== id));\n' +
        '  try {\n    await api.save(id);\n  } catch (error) {\n    todos(before);\n    throw error;\n  }\n});',
      template: '<p @click=${remove(1)}>${remove.error()?.message}</p>',
    },
    right: {
      // A choice made once, sent and then shown
      setup:
        'const starred = signal(false);\nconst star = action(async () => {\n  const next = !starred();\n' +
        '  await api.save(JSON.stringify({ starred: next }));\n  starred(next);\n});',
      template: "<p @click=${star()}>${starred() ? 'on' : 'off'} ${star.error()?.message}</p>",
    },
  },
];

const GROUPS: Record<string, Pair[]> = {
  'a template that is a value': TEMPLATES,
  'a signal without its call, outside the place of a value': SIGNALS,
  'a value that is changed in place': IN_PLACE,
  'a value that is read once': READ_ONCE,
  'an effect that never comes to rest': ENDLESS,
  'a failure that nothing shows': FAILURES,
};
const pairs = Object.values(GROUPS).flat();

const source = ({ before = '', setup = '', template }: Case, name: string): string =>
  `${HEAD}${before}\nexport const ${name} = defineComponent(() => {\n${setup}\nreturn html\`<main>${template}</main>\`;\n});\n`;

/** What the check printed for each file: a line of `code message` for each diagnostic, in the order of the file */
const printed = new Map<string, string[]>();

beforeAll(async () => {
  const files: Record<string, string> = { 'src/store.ts': STORE, 'src/card.ts': CARD };
  const names: string[] = [];
  pairs.forEach(({ wrong, right }, i) => {
    files[`src/wrong${i}.ts`] = source(wrong, `Wrong${i}`);
    files[`src/right${i}.ts`] = source(right, `Right${i}`);
    names.push(`Wrong${i}`, `Right${i}`);
  });
  files['src/main.ts'] =
    "import { defineComponent, html, mount } from 'thane';\n" +
    names.map((name) => `import { ${name} } from './${name[0]!.toLowerCase()}${name.slice(1)}.js';\n`).join('') +
    `const App = defineComponent(() => html\`${names.map((name) => `\${${name}()}`).join('')}\`);\nmount(App);\n`;
  for (const line of (await checkFiles(files)).split('\n')) {
    const found = /^src\/(\w+)\.ts:\d+:\d+ - (?:error|warning) (\w+): (.*)$/.exec(line);
    if (found) printed.set(found[1]!, [...(printed.get(found[1]!) ?? []), `${found[2]} ${found[3]}`]);
  }
}, 60_000);

for (const [group, cases] of Object.entries(GROUPS)) {
  describe(group, () => {
    for (const pair of cases) {
      const i = pairs.indexOf(pair);
      test(`${pair.what}: refused`, () => {
        const lines = printed.get(`wrong${i}`) ?? [];
        // In any order: the lint rules and the template compiler report a file each in its turn
        const missing = pair.reports.filter((start) => {
          const at = lines.findIndex((line) => line.startsWith(start));
          if (at < 0) return true;
          lines.splice(at, 1);
          return false;
        });
        expect({ missing, more: lines }).toEqual({ missing: [], more: [] });
      });
      test(`${pair.what}: as its fix has it`, () => {
        expect(printed.get(`right${i}`) ?? []).toEqual([]);
      });
    }
  });
}
