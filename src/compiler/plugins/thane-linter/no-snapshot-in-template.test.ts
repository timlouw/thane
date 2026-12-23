/**
 * THANE417 (no-snapshot-in-template): a template that reads a variable which a setup filled from a signal once.
 *
 * The first part runs the rule on syntax alone, which is what it has for the signals a file declares. The second
 * runs it on a project the build's type check has read, where a store's signal, a prop that is a value and a
 * method of the language are known. A whole build that fails on the rule is in src/compiler/findings.test.ts.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import ts from 'typescript';
import { ErrorCode } from '../../errors.js';
import {
  createTempProject,
  removeTempProject,
  typeCheckProject,
  type TempProject,
} from '../../testing/build-project.js';
import { UNTYPED, type CalleeKinds } from '../../utils/callee-kinds.js';
import { noSnapshotInTemplate } from './rules/index.js';

/** What the rule reports for a source: each diagnostic as its two sentences */
const lint = (source: string, path = 'test.ts', types: CalleeKinds = UNTYPED): string[] => {
  const sourceFile = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const diagnostics = noSnapshotInTemplate.check(sourceFile, path, types);
  for (const diagnostic of diagnostics) {
    expect(diagnostic.code).toBe(ErrorCode.NO_SNAPSHOT_IN_TEMPLATE);
    expect(diagnostic.severity).toBe('error');
  }
  return diagnostics.map((diagnostic) => `${diagnostic.message} ${diagnostic.fix}`);
};

/** A module with one component: `setup` is the lines of its setup, `before` those of the module */
const component = (setup: string, template: string, before = ''): string => `
import { defineComponent, signal, computed, html, when, repeat, untrack } from 'thane';
import { Card } from './card.js';
const theme = signal('light');
${before}
export const App = defineComponent(({ props }) => {
  const count = signal(0);
  const items = signal([{ id: 1, name: 'a' }]);
  ${setup}
  return html\`${template}\`;
});
`;

describe('THANE417: a variable a setup read from a signal, shown in a template', () => {
  test('a read, and a value worked out from one', () => {
    expect(lint(component('const n = count();', '<p>${n}</p>'))).toEqual([
      '`n` was read once from `count()` in setup and will not update. ' +
        'Read `count()` in the template, or make `n` a `computed`.',
    ]);
    expect(
      lint(
        component(
          'const double = count() * 2; const label = `${count()} items`; let last = items().at(-1);',
          '<p title=${label}>${double} ${last}</p>',
        ),
      ),
    ).toEqual([
      '`label` was read once from `count()` in setup and will not update. ' +
        'Read ``${count()} items`` in the template, or make `label` a `computed`.',
      '`double` was read once from `count()` in setup and will not update. ' +
        'Read `count() * 2` in the template, or make `double` a `computed`.',
      '`last` was read once from `items()` in setup and will not update. ' +
        'Read `items().at(-1)` in the template, or make `last` a `computed`.',
    ]);
  });

  test('a pattern: the fix names the member it takes', () => {
    expect(
      lint(
        component(
          'const { name, id: key } = items()[0]!; const [first] = items(); const { ...rest } = items()[0]!;',
          '<p class=${name} id=${key}>${first.name} ${rest.id}</p>',
        ),
      ),
    ).toEqual([
      '`name` was read once from `items()` in setup and will not update. ' +
        'Read `items()[0].name` in the template, or make `name` a `computed`.',
      '`key` was read once from `items()` in setup and will not update. ' +
        'Read `items()[0].id` in the template, or make `key` a `computed`.',
      '`first` was read once from `items()` in setup and will not update. ' +
        'Read `items()[0]` in the template, or make `first` a `computed`.',
      '`rest` was read once from `items()` in setup and will not update. ' +
        'Read `items()` in the template, or in a `computed` that the template calls.',
    ]);
  });

  test('through another variable: the fix names the signal, since a computed over the variable would not follow', () => {
    expect(
      lint(component('const n = count(); const next = n + 1; const label = `${next} items`;', '<p>${label}</p>')),
    ).toEqual([
      '`label` was read once from `count()` in setup and will not update. ' +
        'Read `count()` in the template, or in a `computed` that the template calls.',
    ]);
  });

  test('a variable of the module, and a signal prop that is called', () => {
    expect(
      lint(component('const size = props.size();', '<p class=${mode}>${size}</p>', "const mode = theme() + '-mode';")),
    ).toEqual([
      '`mode` was read once from `theme()` as the module loaded and will not update. ' +
        "Read `theme() + '-mode'` in the template, or make `mode` a `computed`.",
      '`size` was read once from `props.size()` in setup and will not update. ' +
        'Read `props.size()` in the template, or make `size` a `computed`.',
    ]);
  });

  test("wherever a template reads a value: a condition, a list, a child's prop, a row, a callback it runs", () => {
    const reported = lint(
      component(
        'const n = count(); const all = items();',
        '${when(n > 1, () => html`<b>many</b>`)}' +
          '<ul>${repeat(all, (item) => html`<li class=${n}>${item.name}</li>`)}</ul>' +
          '${Card({ size: n })}<p>${items().filter((item) => item.id === n).length}</p>',
      ),
    );
    expect(reported.map((line) => line.slice(0, line.indexOf(' was')))).toEqual(['`n`', '`all`', '`n`', '`n`', '`n`']);
  });

  test('a function or a computed of the file that reads one, however far down', () => {
    expect(
      lint(
        component(
          'const n = count(); const next = () => n + 1; const shout = () => `${next()}!`; ' +
            'const big = computed(() => next() > 3); function plain() { return n; }',
          '<p title=${shout()}>${when(big(), () => html`<b>big</b>`)} ${plain()}</p>',
        ),
      ),
    ).toEqual([
      '`n` was read once from `count()` in setup, so this `computed` will not run again when that changes. ' +
        'Read `count()` here, in the place of `n`, or `untrack()` it in setup if once is meant.',
      '`shout()` reads `n`, which was read once in setup and will not update. ' +
        'Read `count()` inside `shout`, which runs each time the template needs it.',
      '`plain()` reads `n`, which was read once in setup and will not update. ' +
        'Read `count()` inside `plain`, which runs each time the template needs it.',
    ]);
  });
});

/** What is reported for a signal that starts from `read`, given `given` */
const STARTS = (given: string, read: string, written = given): string =>
  `\`signal(${given})\` reads \`${read}\` once, in setup, and will not follow it. ` +
  `Write \`linked(() => ${written})\`, which follows it and can still be written, or \`untrack()\` the read if once is meant.`;

/** What is reported for an effect that only copies `value` into `name` */
const COPIES = (value: string, name: string): string =>
  `An effect that only copies \`${value}\` into \`${name}\` is a second way to write a signal that follows another. ` +
  `Declare \`${name} = linked(() => ${value})\` in place of the signal and the effect.`;

describe('THANE417: a signal of a setup that starts from a read of another signal', () => {
  test('a read of a signal of the setup, and of the module, in the first value of a signal', () => {
    expect(
      lint(
        component(
          'const first = signal(items()[0]!.name); const mode = signal(`${theme()}-mode`);',
          '<p>${first()} ${mode()}</p>',
        ),
      ),
    ).toEqual([STARTS('items()[0]!.name', 'items()'), STARTS('`${theme()}-mode`', 'theme()')]);
  });

  test('an object literal, which the fix wraps for the arrow', () => {
    expect(lint(component('const totals = signal({ count: count() });', '<p>${totals().count}</p>'))).toEqual([
      STARTS('{ count: count() }', 'count()', '({ count: count() })'),
    ]);
  });

  test('a signal made in a block of the setup, which runs once with it', () => {
    expect(
      lint(component('let draft = signal(0); if (count() > 0) { draft = signal(count()); }', '<p>${draft()}</p>')),
    ).toEqual([STARTS('count()', 'count()')]);
  });

  test('an effect that only copies a value worked out from a signal into a signal of the setup', () => {
    expect(
      lint(
        component(
          "const name = signal(''); effect(() => name(items()[0]?.name ?? ''));\n" +
            '  const next = signal(0); effect(() => {\n    next(count() + 1);\n  });',
          '<p>${name()} ${next()}</p>',
        ).replace('untrack }', 'untrack, effect }'),
      ),
    ).toEqual([COPIES("items()[0]?.name ?? ''", 'name'), COPIES('count() + 1', 'next')]);
  });

  describe('near misses, which build', () => {
    const clean = (setup: string, template: string, before = ''): void =>
      expect(lint(component(setup, template, before).replace('untrack }', 'untrack, effect }'))).toEqual([]);

    test('a first value read once on purpose, or with no signal read', () => {
      clean(
        'const initial = signal(untrack(() => count())); const zero = signal(0); const all = signal(items);' +
          ' const made = signal(make()); const list = signal([...[1, 2]]);',
        '<p>${initial()} ${zero()} ${all()().length} ${made()} ${list().length}</p>',
      );
    });

    test('without the type check, a prop: a value, and one that is called', () => {
      clean('const label = signal(props.label); const size = signal(props.size());', '<p>${label()} ${size()}</p>');
    });

    test('a signal made in a function of the setup, which runs later, and one of the module', () => {
      clean(
        'const reset = () => { const fresh = signal(count()); return fresh; };',
        '<button @click=${() => reset()}>${count()}</button>',
        'const shared = signal(theme());',
      );
    });

    test('an effect that reads what it writes, does more than copy, or writes a signal the setup did not make', () => {
      clean(
        "const n = signal(0); effect(() => n(n() + count())); const name = signal('');" +
          " effect(() => { name(String(count())); console.log('copied'); });" +
          " effect(() => { if (count() > 1) name('many'); }); effect(() => theme(String(count())));" +
          " effect(() => name('fixed')); effect(() => name(untrack(() => String(count()))));",
        '<p>${n()} ${name()}</p>',
      );
    });
  });
});

describe('THANE417: what is not a snapshot shown in a template', () => {
  const clean = (setup: string, template: string, before = ''): void =>
    expect(lint(component(setup, template, before))).toEqual([]);

  test('a signal, a computed, a function, a template and a plain value', () => {
    clean(
      'const draft = signal(0); const double = computed(() => count() * 2); const next = () => count() + 1; ' +
        "const badge = html`<b>${count()}</b>`; const title = 'Total'; const el = document.title;",
      '<p title=${title}>${draft()} ${double()} ${next()} ${badge} ${el}</p>',
    );
  });

  test('a signal made from a read is one in an excerpt too, which has no imports', () => {
    expect(
      lint(
        'const count = signal(0);\nconst draft = signal(count());\n' +
          'html`<input bind:value=${draft} /><p>${when(draft, html`<b>set</b>`)}</p>`;',
      ),
    ).toEqual([]);
  });

  test('a value read once on purpose, with untrack()', () => {
    clean('const initial = untrack(() => count());', '<p>${initial}</p>');
  });

  test('a variable no template reads, and one only a handler reads', () => {
    clean(
      'const n = count(); const start = count(); console.log(n);',
      '<button @click=${() => count(start)}>${Card({ onPick: () => count(start), reset() { count(start); } })}</button>',
    );
  });

  test('a signal or a function the variable holds, called in the template', () => {
    clean(
      'const first = items()[0]!; const form = make(count());',
      '<p>${first.name()} ${form.title()} ${form.check(1)}</p>',
    );
  });

  test("a row's parameter, a function's parameter and a variable of another block under the same name", () => {
    clean(
      'const n = count(); const row = (n: { name: string }) => html`<li>${n.name}</li>`; ' +
        'const other = () => { const n = 1; return html`<i>${n}</i>`; };',
      '<ul>${repeat(items(), (n) => html`<li>${n.name}</li>`)}</ul>${row(items()[0]!)}${other()}',
    );
  });

  test('a name that is a property and not the variable', () => {
    clean('const name = items()[0]!.name;', '<p>${items()[0]!.name} ${{ name: 1 }.name}</p>${Card({ name: "x" })}');
  });

  test('without the type check, a prop that is not called and a signal of another module are not known', () => {
    clean("import { user } from './store.js';", '<p></p>');
    expect(lint(component('const label = props.label; const who = user();', '<p>${label} ${who}</p>'))).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// With the build's type check
// ─────────────────────────────────────────────────────────────────────────────

const STORE = `import { signal, computed, type Signal } from 'thane';
export const user = signal({ name: 'Ada', tags: ['a'] });
export const cart = { total: computed(() => 3), count: signal(0) };
export const stamp = (): number => 1;
export const translate: Signal<(key: string) => string> = signal((key: string) => key);
export const rows = signal([signal('a')]);
`;

const HEAD = `import { defineComponent, signal, computed, html, when, repeat, type Signal } from 'thane';
import { user, cart, stamp, translate, rows } from './store.js';
`;

const STEPPER = `export const Stepper = defineComponent<{ count: Signal<number>; onPick: () => void }>(
  ({ props }) => html\`<button @click=\${props.onPick}>\${props.count()}</button>\`,
);
`;

type Props = '{ label: string; rows: string[]; count: Signal<number>; onPick: () => void }';
const PROPS: Props = '{ label: string; rows: string[]; count: Signal<number>; onPick: () => void }';

const FILES: Record<string, string> = {
  'src/store.ts': STORE,
  // A store's signal, a member that is one, and a plain function of the store
  'src/stored.ts': `${HEAD}
export const Stored = defineComponent(() => {
  const name = user().name;
  const total = cart.total();
  const now = stamp();
  return html\`<p title=\${name}>\${total} \${now}</p>\`;
});
`,
  // Props that are values, and props that are a signal and a function handed on
  'src/taken.ts': `${HEAD}${STEPPER}
export const Taken = defineComponent<${PROPS}>(({ props }) => {
  const label = props.label;
  const size = props.rows.length;
  const { rows: list } = props;
  const { count, onPick } = props;
  const all = { ...props };
  const whole = props;
  return html\`<p title=\${label}>\${size} \${count()} \${all.label} \${whole.label}</p>
    <ul>\${repeat(list, (row) => html\`<li>\${row}</li>\`)}</ul>\${Stepper({ count, onPick })}\`;
});
`,
  'src/parameter.ts': `${HEAD}
export const Parameter = defineComponent<${PROPS}>(
  ({ props: { label, count, rows: [first] } }) => html\`<p title=\${label}>\${count()} \${first}</p>\`,
);
`,
  'src/context.ts': `${HEAD}
export const Context = defineComponent<${PROPS}>((ctx) => {
  const label = ctx.props.label;
  const shout = () => label.toUpperCase();
  return html\`<p title=\${shout()}>\${ctx.props.label}</p>\`;
});
`,
  // A method of the language reads the value; a signal or a function the variable holds does not
  'src/called.ts': `${HEAD}
export const Called = defineComponent(() => {
  const name = user().name;
  const tags = user().tags;
  const form = { title: signal('a'), note: user().name };
  const t = translate();
  const first = rows()[0]!;
  return html\`<p title=\${name.trim()}>\${tags.join(', ')} \${form.title()} \${t('title')} \${first()}</p>
    \${when(first(), () => html\`<b>on</b>\`)}<i>\${form.note}</i>\`;
});
`,
  // Signals that start from a store's signal, a signal prop, a prop that is a value and a function of the store
  'src/started.ts': `${HEAD}
export const Started = defineComponent<${PROPS}>(({ props }) => {
  const name = signal(user().name);
  const label = signal(props.label);
  const count = signal(props.count());
  const now = signal(stamp());
  return html\`<p title=\${label()}>\${name()} \${count()} \${now()}</p>\`;
});
`,
};

let project: TempProject;
let types: CalleeKinds;
let endBuild: () => void;

const lintFile = (file: string): string[] => lint(FILES[`src/${file}`]!, join(project.srcDir, file), types);

beforeAll(async () => {
  const { 'src/store.ts': _store, ...sources } = FILES;
  project = await createTempProject("import './stored.js';\n", {
    'src/store.ts': STORE,
    ...sources,
  });
  const checked = await typeCheckProject(project);
  types = checked.types;
  endBuild = checked.end;
  // The fixtures have no type error: the check prints only the line that says it runs
  expect(checked.printed.slice(1)).toEqual([]);
}, 60000);

afterAll(async () => {
  endBuild?.();
  await removeTempProject(project);
});

describe('THANE417 with the type check', () => {
  test("a store's signal and a member that is one; a plain function of the store is not a read", () => {
    expect(lintFile('stored.ts')).toEqual([
      '`name` was read once from `user()` in setup and will not update. ' +
        'Read `user().name` in the template, or make `name` a `computed`.',
      '`total` was read once from `cart.total()` in setup and will not update. ' +
        'Read `cart.total()` in the template, or make `total` a `computed`.',
    ]);
  });

  test('a prop that is a value; a signal or a function handed on, and the props whole, are not', () => {
    expect(lintFile('taken.ts')).toEqual([
      '`label` was read once from `props.label` in setup and will not update. ' +
        'Read `props.label` in the template, or make `label` a `computed`.',
      '`size` was read once from `props.rows` in setup and will not update. ' +
        'Read `props.rows.length` in the template, or make `size` a `computed`.',
      '`all` was read once from `props` in setup and will not update. ' +
        'Read `props` in the template, or in a `computed` that the template calls.',
      '`list` was read once from `props` in setup and will not update. ' +
        'Read `props.rows` in the template, or make `list` a `computed`.',
    ]);
  });

  test("a prop the setup's parameter takes out", () => {
    expect(lintFile('parameter.ts')).toEqual([
      '`label` was read once from `props.label` in setup and will not update. ' +
        "Take `props` in the setup's parameter, and read `props.label` in the template.",
      '`first` was read once from `props.rows[0]` in setup and will not update. ' +
        "Take `props` in the setup's parameter, and read `props.rows[0]` in the template.",
    ]);
  });

  test('the props under the name of the context, and a function that reads the variable', () => {
    expect(lintFile('context.ts')).toEqual([
      '`shout()` reads `label`, which was read once in setup and will not update. ' +
        'Read `ctx.props.label` inside `shout`, which runs each time the template needs it.',
    ]);
  });

  test('a method of the language reads the value; what the variable holds and calls does not', () => {
    expect(lintFile('called.ts')).toEqual([
      '`name` was read once from `user()` in setup and will not update. ' +
        'Read `user().name` in the template, or make `name` a `computed`.',
      '`tags` was read once from `user()` in setup and will not update. ' +
        'Read `user().tags` in the template, or make `tags` a `computed`.',
      // An object that holds a signal beside a value read once: the value is what does not follow
      '`form` was read once from `user()` in setup and will not update. ' +
        'Read `user()` in the template, or in a `computed` that the template calls.',
    ]);
  });

  test("a signal that starts from a store's signal or a signal prop; not from a prop that is a value", () => {
    expect(lintFile('started.ts')).toEqual([STARTS('user().name', 'user()'), STARTS('props.count()', 'props.count()')]);
  });
});
