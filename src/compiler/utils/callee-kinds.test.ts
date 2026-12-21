/**
 * What a called name is by its type (callee-kinds.ts), asked of the program the build's type check makes: a
 * signal, a read-only signal and a plain function, each local and imported, under another name, and inside a
 * template value the check rewrites; and the answers that stay 'unknown'.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PluginBuild } from '../bundler.js';
import ts from 'typescript';
import { TypesEndPlugin } from '../plugins/tsc-type-checker/tsc-type-checker.js';
import { ThaneLinterPlugin } from '../plugins/thane-linter/thane-linter.js';
import type { LintRuleDefinition } from '../plugins/thane-linter/rules/types.js';
import { createTempProject, removeTempProject, typeCheckHooks, type TempProject } from '../testing/build-project.js';
import { UNTYPED, createTypeSource, type CalleeKind, type CalleeKinds } from './callee-kinds.js';

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: 'ESNext',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    lib: ['ESNext', 'DOM'],
    strict: true,
    skipLibCheck: true,
    noEmit: true,
  },
  include: ['./src/**/*.ts', './.thane/types/**/*.d.ts'],
});

const STORE = `import { signal, computed, type ReadonlySignal, type Signal } from 'thane';

export const price = signal(10);
export const doubled = computed(() => price() * 2);
export const label: ReadonlySignal<string> = computed(() => 'x');
export const format = (amount: number): string => '$' + amount;
export function plain(): number {
  return 1;
}
export const maybe: Signal<number> | undefined = price;
export const either: Signal<number> | (() => number) = price;
export const cart = { total: computed(() => price()), count: signal(0), clear: (): void => {} };
export { price as cost };
export const loadName = async (): Promise<string> => 'x';
export const user = computed(async () => price() + 1);
export const byName = computed(loadName);
export const promised = computed(() => Promise.resolve(1));
`;

const MAIN = `import { defineComponent, html, signal, computed, type Signal } from 'thane';
import { price, doubled, label, format, plain, maybe, either, cart, cost, user } from './store.js';
import * as store from './store.js';

declare const untyped: any;
const lookalike = Object.assign(() => 1, { subscribe: (callback: (value: number) => void) => () => callback(1) });

export const App = defineComponent<{ title?: Signal<string> }>(({ props }) => {
  const count = signal(0);
  const total = computed(() => count() + price());
  const helper = () => count() * 2;
  const alias = price;
  const size = 3;
  const names = ['a', 'b'];
  const { count: held } = cart;
  const found = [price].find(Boolean);
  return {
    template: html\`
      <p title=\${format(price())} @click=\${() => (count(count() + 1), cart.clear())}>
        \${count()} \${doubled()} \${label()} \${total()} \${helper()} \${plain()} \${untyped()} \${alias()}
        \${cost()} \${store.price()} \${cart.total()} \${cart.count()} \${maybe?.()}
        \${either()} \${props.title?.()} \${lookalike()} \${size}
        \${names.join()} \${Date.now()} \${String(size)} \${names.map(helper).length}
        \${user()} \${user.loading()} \${String(user.error())} \${store.byName()} \${void user.reload()}
      </p>
    \`,
  };
});
`;

/**
 * The plugin's callbacks, as the bundler would call them: `start` runs the check and returns what it prints, `end`
 * is the end of that build
 */
const typeCheck = (
  projectRoot: string,
  types: ReturnType<typeof createTypeSource>,
): { start: () => Promise<string[]>; end: () => void } => {
  let onEnd: (() => unknown) | undefined;
  const { start: onStart } = typeCheckHooks({ strict: false, projectRoot, types });
  TypesEndPlugin(types).setup({ onEnd: (cb: () => unknown) => (onEnd = cb) } as unknown as PluginBuild);
  const start = async (): Promise<string[]> => {
    const printed: string[] = [];
    const saved = { log: console.log, warn: console.warn, error: console.error };
    console.log = console.warn = console.error = (...args: unknown[]) => void printed.push(args.join(' '));
    try {
      await onStart();
    } finally {
      Object.assign(console, saved);
    }
    return printed;
  };
  return { start, end: () => void onEnd?.() };
};

let project: TempProject;
const types = createTypeSource();
let check: () => Promise<string[]>;
let endBuild: () => void;
let mainPath = '';

/** The kind of `text`, where it stands after `before` in the file as it is on disk */
const kind = (file: string, before: string, text: string, from: CalleeKinds = types): CalleeKind => {
  const path = join(project.srcDir, file);
  const source = readFileSync(path, 'utf8');
  const at = source.indexOf(before + text);
  if (at === -1) throw new Error(`${before}${text} is not in ${file}`);
  const start = at + before.length;
  return from.kindAt(path, start, start + text.length);
};

beforeAll(async () => {
  project = await createTempProject(MAIN, { 'tsconfig.json': TSCONFIG, 'src/store.ts': STORE });
  mainPath = project.entryPath;
  ({ start: check, end: endBuild } = typeCheck(project.root, types));
  // The fixture has no type error: only the line that says the check runs
  expect(await check()).toHaveLength(1);
}, 60000);

afterAll(async () => {
  await removeTempProject(project);
});

describe('what a called name is, by its type', () => {
  test('a signal: local, imported, under another name, a member', () => {
    expect(kind('main.ts', '${', 'count')).toBe('signal');
    expect(kind('main.ts', 'format(', 'price')).toBe('signal');
    expect(kind('main.ts', '${', 'alias')).toBe('signal');
    expect(kind('main.ts', '${', 'cost')).toBe('signal');
    expect(kind('main.ts', '${', 'store.price')).toBe('signal');
    expect(kind('main.ts', '${', 'cart.count')).toBe('signal');
    expect(kind('store.ts', 'computed(() => ', 'price')).toBe('signal');
  });

  test('a read-only signal: a computed, local and imported, one declared ReadonlySignal, a member', () => {
    expect(kind('main.ts', '${', 'total')).toBe('readonly-signal');
    expect(kind('main.ts', '${', 'doubled')).toBe('readonly-signal');
    expect(kind('main.ts', '${', 'label')).toBe('readonly-signal');
    expect(kind('main.ts', '${', 'cart.total')).toBe('readonly-signal');
  });

  test('an async computed: imported, a member, where it is declared, and the call that makes one', () => {
    expect(kind('main.ts', '${', 'user')).toBe('async-computed');
    expect(kind('main.ts', '${', 'store.byName')).toBe('async-computed');
    expect(kind('main.ts', 'cost, ', 'user')).toBe('async-computed');
    expect(kind('store.ts', 'const ', 'promised')).toBe('async-computed');
    // The call, whose type the overload of `computed` gives: an async function, one by name, one that returns a promise
    expect(kind('store.ts', '= ', 'computed(async () => price() + 1)')).toBe('async-computed');
    expect(kind('store.ts', '= ', 'computed(loadName)')).toBe('async-computed');
    expect(kind('store.ts', '= ', 'computed(() => Promise.resolve(1))')).toBe('async-computed');
    expect(kind('store.ts', '= ', 'computed(() => price() * 2)')).toBe('readonly-signal');
  });

  test('the members of an async computed: its states are read-only signals, the rest are functions', () => {
    expect(kind('main.ts', '${', 'user.loading')).toBe('readonly-signal');
    expect(kind('main.ts', '${String(', 'user.error')).toBe('readonly-signal');
    expect(kind('main.ts', '${void ', 'user.reload')).toBe('function');
    const member = (name: string): CalleeKind => {
      const start = readFileSync(mainPath, 'utf8').indexOf('cost, user') + 'cost, '.length;
      return types.kindAt(mainPath, start, start + 'user'.length, [name]);
    };
    expect(member('loading')).toBe('readonly-signal');
    expect(member('load')).toBe('function');
  });

  test('a plain function: local, imported, a member, and one that only looks like a signal', () => {
    expect(kind('main.ts', '${', 'helper')).toBe('function');
    expect(kind('main.ts', 'title=${', 'format')).toBe('function');
    expect(kind('main.ts', '${', 'plain')).toBe('function');
    expect(kind('main.ts', '1), ', 'cart.clear')).toBe('function');
    // Its subscribe is not the one thane declares
    expect(kind('main.ts', '${', 'lookalike')).toBe('function');
  });

  test('a builtin: a method of a value and a function of the language, which the libraries declare', () => {
    expect(kind('main.ts', '${', 'names.join')).toBe('builtin');
    expect(kind('main.ts', '${', 'Date.now')).toBe('builtin');
    expect(kind('main.ts', '${', 'String')).toBe('builtin');
    expect(kind('main.ts', '${', 'names.map')).toBe('builtin');
  });

  test('a value that may be missing is what it is when it is there', () => {
    expect(kind('main.ts', '${', 'maybe')).toBe('signal');
    expect(kind('main.ts', '${', 'props.title')).toBe('signal');
  });

  test('whether a value may be missing: `undefined` or `null` in its type', () => {
    const missing = (before: string, text: string, from: CalleeKinds = types): boolean => {
      const source = readFileSync(mainPath, 'utf8');
      const start = source.indexOf(before + text) + before.length;
      return from.mayBeMissing(mainPath, start, start + text.length);
    };
    expect(missing('${', 'maybe')).toBe(true);
    expect(missing('${', 'props.title')).toBe(true);
    expect(missing('const ', 'found')).toBe(true);
    expect(missing('${', 'user')).toBe(false);
    expect(missing('${', 'cart.total')).toBe(false);
    expect(missing('${', 'size')).toBe(false);
    // Without a program, and of a span that is no expression's, nothing is known to be missing
    expect(missing('${', 'maybe', UNTYPED)).toBe(false);
    expect(missing('${', 'maybe?.')).toBe(false);
  });

  test('a name where it is declared, taken out of a value or imported, as where it is called', () => {
    expect(kind('main.ts', 'const ', 'count')).toBe('signal');
    expect(kind('main.ts', 'const ', 'total')).toBe('readonly-signal');
    expect(kind('main.ts', 'const ', 'helper')).toBe('function');
    expect(kind('main.ts', 'count: ', 'held')).toBe('signal');
    expect(kind('main.ts', 'import { ', 'price')).toBe('signal');
    expect(kind('main.ts', 'price, ', 'doubled')).toBe('readonly-signal');
    expect(kind('main.ts', 'label, ', 'format')).toBe('function');
    expect(kind('main.ts', 'cart, ', 'cost')).toBe('signal');
    // One that may be missing is what it is when it is there
    expect(kind('main.ts', 'const ', 'found')).toBe('signal');
    expect(kind('main.ts', 'plain, ', 'maybe')).toBe('signal');
    // A value that is not called
    expect(kind('main.ts', 'const ', 'size')).toBe('unknown');
    expect(kind('main.ts', 'import * as ', 'store')).toBe('unknown');
  });

  test('a member of a name, asked for where the name is declared or imported', () => {
    const member = (before: string, name: string, ...members: string[]): CalleeKind => {
      const source = readFileSync(mainPath, 'utf8');
      const start = source.indexOf(before + name) + before.length;
      return types.kindAt(mainPath, start, start + name.length, members);
    };
    expect(member('either, ', 'cart', 'count')).toBe('signal');
    expect(member('either, ', 'cart', 'total')).toBe('readonly-signal');
    expect(member('either, ', 'cart', 'clear')).toBe('function');
    expect(member('import * as ', 'store', 'price')).toBe('signal');
    expect(member('import * as ', 'store', 'cart', 'total')).toBe('readonly-signal');
    expect(member('import * as ', 'store', 'format')).toBe('function');
    expect(member('const ', 'names', 'join')).toBe('builtin');
    // One that may be missing, and one of a value that may be
    expect(member('const ', 'found', 'subscribe')).toBe('function');
    expect(member('import * as ', 'store', 'maybe')).toBe('signal');
    // No such member, and a member that is not called
    expect(member('either, ', 'cart', 'absent')).toBe('unknown');
    expect(member('const ', 'names', 'length')).toBe('unknown');
  });

  test('whether the check read a file', () => {
    expect(types.has(mainPath)).toBe(true);
    // Either kind of slash names the file
    expect(types.has(mainPath.replaceAll('\\', '/'))).toBe(true);
    expect(types.has(mainPath.replaceAll('/', '\\'))).toBe(true);
    expect(types.has(join(project.srcDir, 'absent.ts'))).toBe(false);
    expect(UNTYPED.has(mainPath)).toBe(false);
    expect(createTypeSource().has(mainPath)).toBe(false);
  });

  test('inside a handler, which the check rewrites, a position is the same code', () => {
    expect(kind('main.ts', '@click=${() => (', 'count')).toBe('signal');
    expect(kind('main.ts', '@click=${() => (count(', 'count')).toBe('signal');
  });

  test("unknown: an untyped name, a value that is not called, two kinds in one type, a span that is no expression's", () => {
    expect(kind('main.ts', '${', 'untyped')).toBe('unknown');
    expect(kind('main.ts', '${', 'size')).toBe('unknown');
    expect(kind('main.ts', '${', 'either')).toBe('unknown');
    expect(kind('main.ts', '${', 'coun')).toBe('unknown');
  });

  test('unknown: a file the program does not have, and no program at all', () => {
    expect(types.kindAt(join(project.srcDir, 'absent.ts'), 0, 5)).toBe('unknown');
    expect(kind('main.ts', '${', 'count', UNTYPED)).toBe('unknown');
    expect(kind('main.ts', '${', 'count', createTypeSource())).toBe('unknown');
  });
});

describe('the signals a computed reads', () => {
  /** What `computedReads` gives for `text`, where it stands after `before` in the file as it is on disk */
  const reads = (file: string, before: string, text: string, from = types): readonly string[] | undefined => {
    const path = join(project.srcDir, file);
    const start = readFileSync(path, 'utf8').indexOf(before + text) + before.length;
    return from.computedReads(path, start, start + text.length);
  };

  test('a computed of the file, an imported one and a member: as the declaring file writes them', () => {
    expect(reads('main.ts', '${', 'total')).toEqual(['count', 'price']);
    expect(reads('main.ts', '${', 'doubled')).toEqual(['price']);
    expect(reads('main.ts', '${', 'cart.total')).toEqual(['price']);
  });

  test('a computed that reads no signal', () => {
    expect(reads('main.ts', '${', 'label')).toEqual([]);
  });

  test('undefined for what is not declared with `computed()`, and without a program', () => {
    expect(reads('main.ts', '${', 'alias')).toBeUndefined();
    expect(reads('main.ts', '${', 'helper')).toBeUndefined();
    expect(reads('main.ts', '${', 'props.title')).toBeUndefined();
    expect(reads('main.ts', '${', 'total', createTypeSource())).toBeUndefined();
  });
});

describe('the program the answers come from', () => {
  test('is the one of the last check: a source that changed is classified as it is now', async () => {
    expect(kind('main.ts', '${', 'helper')).toBe('function');
    writeFileSync(
      mainPath,
      MAIN.replace('const helper = () => count() * 2;', 'const helper = computed(() => count() * 2);'),
    );
    await check();
    expect(kind('main.ts', '${', 'helper')).toBe('readonly-signal');
    expect(kind('main.ts', '${', 'count')).toBe('signal');
    writeFileSync(mainPath, MAIN);
    await check();
    expect(kind('main.ts', '${', 'helper')).toBe('function');
  }, 60000);

  test('is gone when a check makes none: a project whose tsconfig.json is removed answers unknown', async () => {
    const bare = await createTempProject(MAIN, { 'src/store.ts': STORE, 'tsconfig.json': null });
    try {
      const own = createTypeSource();
      own.use({ program: ts.createProgram({ rootNames: [], options: {} }), toChecked: (_file, position) => position });
      await typeCheck(bare.root, own).start();
      expect(own.kindAt(bare.entryPath, MAIN.indexOf('${count()}') + 2, MAIN.indexOf('${count()}') + 7)).toBe(
        'unknown',
      );
    } finally {
      await removeTempProject(bare);
    }
  }, 60000);

  test('is gone when the build ends, and the next build has its own', async () => {
    expect(kind('main.ts', '${', 'count')).toBe('signal');
    endBuild();
    expect(kind('main.ts', '${', 'count')).toBe('unknown');
    await check();
    expect(kind('main.ts', '${', 'count')).toBe('signal');
  }, 60000);
});

describe('the linter gives each rule the kinds', () => {
  test('a rule reads the kind of a name in the file it checks', async () => {
    const seen: CalleeKind[] = [];
    const rule: LintRuleDefinition = {
      meta: { code: 'THANE499', name: 'probe', severity: 'warning', description: 'records what it is given' },
      check: (sourceFile, filePath, kinds) => {
        for (const name of ['count', 'doubled', 'helper']) {
          const start = sourceFile.text.indexOf('${' + name) + 2;
          seen.push(kinds?.kindAt(filePath, start, start + name.length) ?? 'unknown');
        }
        return [];
      },
    };
    let onLoad: ((args: { path: string }) => Promise<unknown>) | undefined;
    ThaneLinterPlugin({ extraRules: [rule], types }).setup({
      onLoad: (_options: unknown, callback: (args: { path: string }) => Promise<unknown>) => (onLoad = callback),
    } as unknown as PluginBuild);
    await onLoad?.({ path: mainPath });
    expect(seen).toEqual(['signal', 'readonly-signal', 'function']);
  });
});

describe('every place a name is used', () => {
  const USES_STORE = `import { action, computed, signal } from 'thane';

export const id = signal(1);
export const user = computed(async () => id());
export const save = action(async () => {});
const local = computed(async () => 1);
export { local as shared };
export const all = { user };
export const failure = (): unknown => local.error();
`;
  const USES_API = `export { user as member } from './store.js';\n`;
  const USES_MAIN = `import { defineComponent, html } from 'thane';
import { user, save, shared } from './store.js';
import { member } from './api.js';
import * as store from './store.js';

// A parameter of the same name is not the store's
export const lengthOf = (user: string): number => user.length;

export const App = defineComponent(() => html\`
  <p @click=\${save()}>\${user()} \${member.loading()} \${String(store.user.error())} \${shared()}</p>
\`);
`;

  let uses: TempProject;
  const source = createTypeSource();

  /** The places `name`, declared after `before` in store.ts, is used: each as its file and the code around it */
  const usesOf = (before: string, name: string, from: CalleeKinds = source): string[] | undefined => {
    const path = join(uses.srcDir, 'store.ts');
    const start = readFileSync(path, 'utf8').indexOf(before + name) + before.length;
    return from
      .referencesOf(path, start, start + name.length)
      ?.map((id) => `${id.getSourceFile().fileName.split('/').pop()}: ${id.parent.getText()}`)
      .sort();
  };

  beforeAll(async () => {
    uses = await createTempProject(USES_MAIN, {
      'tsconfig.json': TSCONFIG,
      'src/store.ts': USES_STORE,
      'src/api.ts': USES_API,
    });
    expect(await typeCheck(uses.root, source).start()).toHaveLength(1);
  }, 60000);

  afterAll(async () => {
    await removeTempProject(uses);
  });

  test('in its own file, imported, under another name, as a member of the module, and in an object', () => {
    expect(usesOf('export const ', 'user')).toEqual([
      'main.ts: member.loading',
      'main.ts: store.user',
      'main.ts: user()',
      'store.ts: user',
    ]);
  });

  test('a name the file exports under another one', () => {
    expect(usesOf('const ', 'local')).toEqual(['main.ts: shared()', 'store.ts: local.error']);
  });

  test('a name that is only called', () => {
    expect(usesOf('export const ', 'save')).toEqual(['main.ts: save()']);
  });

  test('undefined without a program, and for a span that is no name', () => {
    expect(usesOf('export const ', 'user', createTypeSource())).toBeUndefined();
    expect(usesOf('export const ', 'user', UNTYPED)).toBeUndefined();
    expect(usesOf('export const ', 'user = computed')).toBeUndefined();
  });
});
