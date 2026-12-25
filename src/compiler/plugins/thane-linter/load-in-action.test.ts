/**
 * THANE436 (load-in-action): a load that an action makes and the app starts itself, told apart from a save, which
 * the user starts. The first part runs the rule on syntax alone, one file at a time; the second on a project the
 * build's type check has read, where the action is in a store and what calls it in a component.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { parse } from '../../typescript.js';
import {
  createTempProject,
  removeTempProject,
  typeCheckProject,
  type TempProject,
} from '../../testing/build-project.js';
import { UNTYPED, type CalleeKinds } from '../../utils/callee-kinds.js';
import { loadInAction } from './rules/load-in-action.js';

const lint = (source: string, path = 'test.ts', types: CalleeKinds = UNTYPED): string[] =>
  loadInAction
    .check(parse(path, source), path, types)
    .map(({ location, message, fix }) => `${location?.line}: ${message} ${fix}`);

const LOADS = (action: string, signal: string, start: string): string =>
  `\`${action}()\` loads \`${signal}\`, and is called ${start}: ` +
  'a load is an async computed, and an action saves what the user changes.';
const DECLARE = (signal: string, load: string): string =>
  `Declare \`const ${signal} = computed(${load})\`: \`${signal}.reload()\` loads again, and ` +
  `\`${signal}.optimistic(…, { key })\` shows a change.`;
const FOLLOWS = (signal: string): string =>
  `Declare \`const ${signal} = computed(async () => …)\`: it follows the signals it reads, and ` +
  `\`${signal}.optimistic(…, { key })\` shows a change.`;

const IMPORTS = "import { action, batch, computed, defineComponent, effect, html, signal } from 'thane';\n";

/** A store of tasks whose action runs `body`, and then `rest` */
const store = (body: string, rest = 'load();'): string => `${IMPORTS}const tasks = signal<Task[]>([]);
const load = action(async () => {
  ${body}
});
${rest}
`;
const FOUND = [`4: ${LOADS('load', 'tasks', 'as its module loads')} ${DECLARE('tasks', 'async () => fetchTasks()')}`];

describe('THANE436: what an action writes that it waited for', () => {
  test('the answer itself, a variable it fills, a part of it, and what is worked out from one', () => {
    expect(lint(store('tasks(await fetchTasks());'))).toEqual(FOUND);
    for (const body of [
      'const list = await fetchTasks(); tasks(list);',
      'let list; list = await fetchTasks(); tasks(list);',
      'const { rows, total } = await fetchTasks(); tasks(rows);',
      'const [first] = await fetchTasks(); tasks([first]);',
      'const list = await fetchTasks(); const open = list.filter((task) => !task.done); tasks(open);',
      'try { const list = await fetchTasks(); if (at < latest) return; tasks(list); } catch (e) { failed(e); }',
      'const list = await fetchTasks(); batch(() => { tasks(list); });',
    ]) {
      expect(lint(store(body)), body).toEqual(FOUND);
    }
  });

  test('by a function of the file that it hands the answer to', () => {
    const landed = 'const landed = (at: number, list: Task[]) => { if (at === latest) tasks(list); };\nload();';
    expect(lint(store('const list = await fetchTasks(); landed(1, list);', landed))).toEqual(FOUND);
  });

  test('is reported once for an action, whatever it writes', () => {
    expect(lint(store('const list = await fetchTasks(); tasks(list); tasks([...list]);'))).toEqual(FOUND);
  });

  test('the fix leaves out a load that needs what the action was given or worked out, and follows a `fetch()`', () => {
    const fix = (line: string): string => lint(store(line))[0]!.split('changes. ')[1]!;
    expect(fix('const at = page(); tasks(await fetchTasks(at));')).toBe(FOLLOWS('tasks'));
    expect(fix("const answer = await fetch('/api/tasks'); tasks(answer);")).toBe(
      DECLARE('tasks', 'async (signal) => …'),
    );
    expect(fix(`tasks(await fetchTasks('${'a'.repeat(60)}'));`)).toBe(DECLARE('tasks', 'async () => …'));
    const given = lint(
      `${IMPORTS}const rows = signal([]);\nconst read = action(async (page: number) => { rows(await fetchRows(page)); });\nread(1);\n`,
    );
    expect(given).toEqual([`3: ${LOADS('read', 'rows', 'as its module loads')} ${FOLLOWS('rows')}`]);
  });
});

/** A component whose setup runs `setup` and returns `returned`, beside an action that loads */
const component = (setup: string, returned = 'html`<p>${tasks().length}</p>`'): string =>
  store('tasks(await fetchTasks());', `export const App = defineComponent(() => {\n${setup}\nreturn ${returned};\n});`);
const VIEW = 'template: html`<p>${tasks().length}</p>`';

describe('THANE436: where the app calls the action itself', () => {
  const starts = (source: string): string[] => lint(source).map((text) => /is called ([^:]*):/.exec(text)![1]!);

  test('from `onMount`, however it is written', () => {
    for (const returned of [
      `{ ${VIEW}, onMount: () => { load(); } }`,
      `{ ${VIEW}, onMount() { void load(); } }`,
      `{ ${VIEW}, onMount: load }`,
      `{ ${VIEW}, onMount: async () => { await load(); } }`,
    ]) {
      expect(starts(component('', returned)), returned).toEqual(['from `onMount`']);
    }
    expect(starts(component('const onMount = () => { load(); };', `{ ${VIEW}, onMount }`))).toEqual(['from `onMount`']);
  });

  test('in a setup, in what the setup runs there and then, and as a module loads', () => {
    expect(starts(component('load();'))).toEqual(['in a setup']);
    expect(starts(component('batch(() => { load(); });'))).toEqual(['in a setup']);
    expect(starts(store('tasks(await fetchTasks());', 'if (online()) load();'))).toEqual(['as its module loads']);
  });

  test('through a function, and through another action', () => {
    const show = 'const show = (page: number) => { shown(page); load(); };\nshow(1);';
    expect(starts(store('tasks(await fetchTasks());', show))).toEqual(['as its module loads']);
    const retry = 'const retry = action(async () => { await load(); });\nfunction start() { retry(); }\nstart();';
    expect(starts(store('tasks(await fetchTasks());', retry))).toEqual(['as its module loads']);
  });

  test('two functions that call each other end the search', () => {
    const cycle = 'const a = () => { load(); b(); };\nconst b = () => { a(); };';
    expect(starts(store('tasks(await fetchTasks());', cycle))).toEqual([]);
  });
});

describe('THANE436: what it leaves alone', () => {
  test('an action that a handler calls, whatever it writes', () => {
    for (const rest of [
      'const App = defineComponent(() => html`<button @click=${load()}>Go</button>`);',
      'const App = defineComponent(() => html`<button @click=${load}>Go</button>`);',
      'const App = defineComponent(() => { const go = () => { load(); }; return html`<p @click=${go}>x</p>`; });',
      'export const again = () => { load(); };',
      "const App = defineComponent(() => ({ template: html`<p>x</p>`, onMount: () => { window.addEventListener('focus', load); setInterval(() => load(), 5000); } }));",
    ]) {
      expect(lint(store('tasks(await fetchTasks());', rest)), rest).toEqual([]);
    }
  });

  test('one that an effect calls: a save of what is typed is written so too', () => {
    expect(lint(store('tasks(await fetchTasks());', 'effect(() => { load(); });'))).toEqual([]);
  });

  test('one that writes nothing of what it waited for', () => {
    for (const body of [
      'await ping(); tasks([]);',
      'const ok = await ping(); if (ok) tasks([]);',
      'const id = await ping(); tasks(state.id); tasks({ id: 1 });',
      'const list = await fetchTasks(); console.log(list);',
      'const list = await fetchTasks(); setTimeout(() => tasks(list), 100);',
    ]) {
      expect(lint(store(body)), body).toEqual([]);
    }
  });

  test('one that does something too: it waits for a call and leaves its answer', () => {
    for (const body of [
      'const auth = await getAuth(); await auth.signIn(); tasks(auth.tasks);',
      'const auth = await getAuth(); if (!auth.user) { await auth.signIn(); } tasks(auth.tasks);',
      'try { await save(draft); tasks(await fetchTasks()); } catch (e) { failed(e); }',
    ]) {
      expect(lint(store(body)), body).toEqual([]);
    }
    // What it waits for is not a call, or is waited for by a function it makes
    for (const body of [
      'await ready; tasks(await fetchTasks());',
      'const again = async () => { await save(draft); }; tasks(await fetchTasks());',
    ]) {
      expect(lint(store(body)), body).toEqual(FOUND);
    }
  });

  test("an `action` that is not thane's", () => {
    const source = store('tasks(await fetchTasks());').replace(
      'import { action, ',
      "import { action } from './mine.js';\nimport { ",
    );
    expect(lint(source)).toEqual([]);
  });
});

const FILES = {
  'src/api.ts': `export type Task = { id: number; title: string };
export const fetchTasks = async (): Promise<Task[]> => [];
export const createTask = async (title: string): Promise<Task> => ({ id: 1, title });
`,
  'src/store.ts': `import { action, computed, signal } from 'thane';
import { createTask, fetchTasks, type Task } from './api.js';
export const tasks = signal<Task[]>([]);
export const load = action(async () => {
  tasks(await fetchTasks());
});
export const last = signal<Task | undefined>(undefined);
export const create = action(async (title: string) => {
  last(await createTask(title));
});
export const loaded = computed(async () => fetchTasks());
export const copy = signal<Task[]>([]);
export const refill = action(async () => {
  copy(await loaded.load());
});
export const seen = signal<Task[]>([]);
export const look = action(async () => {
  seen(await fetchTasks());
});
`,
  'src/again.ts': `import { load } from './store.js';
export { look as peek } from './store.js';
export const again = (): void => void load();
`,
  'src/page.ts': `import { defineComponent, html, when } from 'thane';
import { again, peek } from './again.js';
import { copy, create, last, load, loaded, look, refill, tasks } from './store.js';
export const Page = defineComponent(() => {
  peek();
  return {
    template: html\`
      <button @click=\${create('new')}>\${last()?.title} \${copy().length} \${tasks().length}</button>
      \${when(load.error() ?? create.error() ?? refill.error() ?? look.error() ?? loaded.error(), (e) => html\`<p>\${e.message}</p>\`)}
    \`,
    onMount: () => {
      again();
      refill();
    },
  };
});
`,
};

describe('with the type check: an action of a store, and what other files do with it', () => {
  let project: TempProject;
  let types: CalleeKinds;
  let endBuild: () => void;

  beforeAll(async () => {
    project = await createTempProject(
      "import { mount } from 'thane';\nimport { Page } from './page.js';\nmount(Page);\n",
      FILES,
    );
    const checked = await typeCheckProject(project);
    types = checked.types;
    endBuild = checked.end;
    expect(checked.printed.slice(1)).toEqual([]);
  }, 60000);

  afterAll(async () => {
    endBuild?.();
    await removeTempProject(project);
  });

  test('reports a load that a component starts, through a function of a third file and under another name', () => {
    // Not `create`, which a button calls, and not `refill`, which copies what an async computed loaded
    expect(lint(FILES['src/store.ts'], join(project.srcDir, 'store.ts'), types)).toEqual([
      `5: ${LOADS('load', 'tasks', 'from `onMount`')} ${DECLARE('tasks', 'async () => fetchTasks()')}`,
      `18: ${LOADS('look', 'seen', 'in a setup')} ${DECLARE('seen', 'async () => fetchTasks()')}`,
    ]);
  });
});
