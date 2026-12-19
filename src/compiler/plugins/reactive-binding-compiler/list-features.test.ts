import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { keyProperty, noListFeatures, readLists, type ListFeatures } from './list-features.js';
import { transformDefineComponentSource } from './index.js';
import { buildAndReadJs, PROD_BUILD } from '../../testing/build-project.js';
import { ErrorCode, TemplateError } from '../../errors.js';
import { buildDefines } from '../../cli/build.js';
import type { BuildConfig } from '../../cli/types.js';

const featuresOf = (source: string): ListFeatures => {
  const features = noListFeatures();
  readLists(ts.createSourceFile('app.ts', source, ts.ScriptTarget.Latest, true), features);
  return features;
};

/** A component whose template is a list with `row` and `options` (the row's markup reads `item`) */
const component = (row: string, options = ''): string => `
import { defineComponent, html, repeat, signal, when } from 'thane';
const rows = signal([{ id: 1, label: 'A', group: { id: 2 } }]);
export const App = defineComponent(() => html\`<ul>\${repeat(rows(), ${row}${options ? `, ${options}` : ''})}</ul>\`);
`;

describe('What the lists of a file ask of the reconciler', () => {
  test('a file without a list asks for nothing', () => {
    expect(featuresOf(`export const x = 1;`)).toEqual(noListFeatures());
  });

  test("a key that is a property's name, written as one or as a function that only reads it", () => {
    for (const options of ["{ key: 'id' }", '{ key: `id` }', '{ key: (row) => row.id }', '{ key: row => row.id }']) {
      expect(featuresOf(component('(item) => html`<li>${item.label}</li>`', options))).toEqual({
        rowIndex: false,
        keyFunctions: false,
        lists: true,
        mounts: false,
      });
    }
  });

  test('a key the reconciler calls: none (the position), a function, a variable or a name no property access reads', () => {
    for (const options of [
      '',
      '{ empty: html`<li>None</li>` }',
      '{ key: (row) => row.group.id }',
      '{ key: (row: { id: number }) => row.id }',
      '{ key: keyOf }',
      '{ key }',
      "{ key: 'a-b' }",
      "{ key: '$id' }",
      '{ ...options }',
      'options',
    ]) {
      expect(featuresOf(component('(item) => html`<li>${item.label}</li>`', options)).keyFunctions).toBe(true);
    }
  });

  test('a row with an index parameter, and a row the scan cannot read', () => {
    expect(featuresOf(component('(item, i) => html`<li>${i}</li>`', "{ key: 'id' }"))).toMatchObject({
      rowIndex: true,
      keyFunctions: false,
    });
    expect(featuresOf(component('row', "{ key: 'id' }")).rowIndex).toBe(true);
    expect(featuresOf(`repeat(...args);`)).toMatchObject({ rowIndex: true, keyFunctions: true, lists: true });
  });

  test("a list in a row's template counts as its own", () => {
    const nested = component(
      '(item) => html`<li>${repeat(item.children, (child, n) => html`<b>${n}</b>`)}</li>`',
      "{ key: 'id' }",
    );
    expect(featuresOf(nested)).toMatchObject({ rowIndex: true, keyFunctions: true });
  });

  test('an onMount in any form, in a file with a list or without one', () => {
    for (const hook of ['onMount: () => start()', 'onMount() { start(); }', 'onMount', "'onMount': start"]) {
      const source = `const start = () => {}; const onMount = start; export const parts = { ${hook} };`;
      expect(featuresOf(source)).toEqual({ ...noListFeatures(), mounts: true });
    }
    expect(featuresOf(`export const parts = { onDestroy: () => stop() };`).mounts).toBe(false);
    const both = component('(item) => html`<li>${item.label}</li>`', "{ key: 'id' }") + 'export const p = { onMount };';
    expect(featuresOf(both)).toMatchObject({ lists: true, mounts: true });
  });

  test("the compiler's key rule: the name a simple key function reads", () => {
    expect(keyProperty('(_k) => _k.id')).toBe('id');
    expect(keyProperty('row => row.id')).toBe('id');
    expect(keyProperty('(_k) => _k["a-b"]')).toBeNull();
    expect(keyProperty('(row) => row.group.id')).toBeNull();
    expect(keyProperty('(_k) => _k.$id')).toBeNull();
  });
});

describe("The compiler and the build's read of the lists agree", () => {
  const compile = (source: string, lists: ListFeatures): string | null =>
    transformDefineComponentSource(source, '/app/app.ts', undefined, { lists });

  const lists: Array<[string, string]> = [
    ['(item) => html`<li>${item.label}</li>`', "{ key: 'id' }"],
    ['(item) => html`<li>${item.label}</li>`', '{ key: (row) => row.id }'],
    ['(item) => html`<li>${item.label}</li>`', '{ key: (row) => row.group.id }'],
    ['(item) => html`<li>${item.label}</li>`', ''],
    ['(item, i) => html`<li>${i}: ${item.label}</li>`', "{ key: 'id' }"],
    ['(item, i) => html`<li>${item.label}</li>`', "{ key: 'id' }"],
    ['(item, i) => html`<li @click=${() => console.log(i)}>${item.label}</li>`', "{ key: 'id' }"],
    ['(item) => html`<li>${when(item.id > 0, html`<b>${item.label}</b>`)}</li>`', "{ key: 'id' }"],
    ['(item, i) => html`<li>${repeat([1, 2], (n, j) => html`<b>${n + j + i}</b>`)}</li>`', "{ key: 'id' }"],
  ];

  test('every list compiles against what the read of its own file found', () => {
    for (const [row, options] of lists) {
      const source = component(row, options);
      expect(() => compile(source, featuresOf(source))).not.toThrow();
    }
  });

  test('a list that needs what the build left out stops the build', () => {
    const none = { ...noListFeatures(), lists: true };
    const fails = (source: string, what: string): void => {
      let error: unknown;
      try {
        compile(source, none);
      } catch (thrown) {
        error = thrown;
      }
      expect(error).toBeInstanceOf(TemplateError);
      expect((error as TemplateError).code).toBe(ErrorCode.PLUGIN_ERROR);
      expect((error as TemplateError).message).toContain(what);
    };
    fails(component('(item, i) => html`<li>${i}</li>`', "{ key: 'id' }"), "reads its row's index");
    fails(component('(item) => html`<li>${item.label}</li>`'), 'keys its rows by a function');
    expect(() => compile(component('(item) => html`<li>${item.label}</li>`', "{ key: 'id' }"), none)).not.toThrow();
  });

  test('a list, or an onMount, that the build’s read did not find stops the build', () => {
    const message = (source: string, lists: ListFeatures): string => {
      try {
        compile(source, lists);
      } catch (thrown) {
        return (thrown as TemplateError).message;
      }
      return '';
    };
    const list = component('(item) => html`<li>${item.label}</li>`', "{ key: 'id' }");
    expect(message(list, noListFeatures())).toContain('did not find this `repeat()`');
    const mounted = `import { defineComponent, html } from 'thane';
export const App = defineComponent(() => ({ template: html\`<p>a</p>\`, onMount: () => console.log('in') }));`;
    expect(message(mounted, noListFeatures())).toContain("did not find this component's `onMount`");
    expect(message(mounted, { ...noListFeatures(), mounts: true })).toBe('');
    // An onMount that does nothing is not kept, and asks for nothing
    expect(message(mounted.replace("console.log('in')", '{}'), noListFeatures())).toBe('');
  });
});

describe('The build constants', () => {
  test("follow the build's read of the lists, and keep the whole reconciler without one", () => {
    const config = { define: {}, isProd: true } as unknown as BuildConfig;
    const read = { ...noListFeatures(), lists: true };
    expect(buildDefines(config, undefined, { ...read, keyFunctions: true })).toMatchObject({
      __THANE_ROW_INDEX__: 'false',
      __THANE_KEY_FUNCTIONS__: 'true',
    });
    expect(buildDefines(config, undefined, { ...read, rowIndex: true })).toMatchObject({
      __THANE_ROW_INDEX__: 'true',
      __THANE_KEY_FUNCTIONS__: 'false',
    });
    expect(buildDefines(config)).toMatchObject({
      __THANE_ROW_INDEX__: 'true',
      __THANE_KEY_FUNCTIONS__: 'true',
      __THANE_ROW_MOUNTS__: 'true',
    });
    // What lets a row's onMount wait for the document: in an app with both a list and an onMount
    const mounts = (lists: boolean, mounts: boolean) =>
      buildDefines(config, undefined, { ...noListFeatures(), lists, mounts })['__THANE_ROW_MOUNTS__'];
    expect([mounts(true, true), mounts(true, false), mounts(false, true), mounts(false, false)]).toEqual([
      'true',
      'false',
      'false',
      'false',
    ]);
  });

  test('what takes a prerendered page over is in a production build that prerenders, and in no other', () => {
    const constant = (config: Partial<BuildConfig>) =>
      buildDefines({ define: {}, ...config } as BuildConfig).__THANE_PRERENDER__;
    expect(constant({ isProd: true, prerender: true })).toBe('true');
    expect(constant({ isProd: true, prerender: false })).toBe('false');
    // A development build reads a name nothing sets, which is off: the build can fold nothing away
    expect(constant({ isProd: false, prerender: true })).toBe('globalThis.__THANE_PRERENDER__');
    expect(constant({ isProd: false, prerender: false })).toBe('globalThis.__THANE_PRERENDER__');
  });

  test('a production build that `thane serve` rebuilds keeps the whole router and the whole reconciler', () => {
    const nothingUsed = {
      usesHead: false,
      usesGuards: false,
      usesLinks: false,
      usesSearch: false,
      usesTransitions: false,
    } as Parameters<typeof buildDefines>[1];
    const lists = { ...noListFeatures(), lists: true };
    const built = { define: {}, isProd: true } as unknown as BuildConfig;
    // Built once: what the routes and the lists do not use is left out
    expect(buildDefines(built, nothingUsed, lists)).toMatchObject({
      __THANE_HEAD__: 'false',
      __THANE_GUARDS__: 'false',
      __THANE_LINKS__: 'false',
      __THANE_SEARCH__: 'false',
      __THANE_TRANSITIONS__: 'false',
      __THANE_ROW_INDEX__: 'false',
      __THANE_KEY_FUNCTIONS__: 'false',
    });
    // Rebuilt on every change: a guard, a head field or a list added while it runs finds its code there
    const served = { define: {}, isProd: true, serve: true } as unknown as BuildConfig;
    expect(buildDefines(served, nothingUsed, lists)).toMatchObject({
      __THANE_DEV__: 'false',
      __THANE_HEAD__: 'true',
      __THANE_GUARDS__: 'true',
      __THANE_LINKS__: 'true',
      __THANE_SEARCH__: 'true',
      __THANE_TRANSITIONS__: 'true',
      __THANE_ROW_INDEX__: 'true',
      __THANE_KEY_FUNCTIONS__: 'true',
    });
  });
});

describe('A production build leaves out the code no list needs', () => {
  // The reconciler's position sync (`r.i!==e`) and its check for a key that is a name
  const sync = /\.i!==/;
  const keyCheck = /typeof [\w$]+=="string"\?/;
  const app = (row: string, options: string) => `
import { defineComponent, html, mount, repeat, signal } from 'thane';
const rows = signal([{ id: 1, label: 'A', group: { id: 2 } }]);
export const App = defineComponent(() => html\`<ul>\${repeat(rows(), ${row}, ${options})}</ul><button @click=\${rows([])}>x</button>\`);
mount(App);
`;

  test("a list keyed by a property's name whose rows read no index: neither", async () => {
    const js = await buildAndReadJs(app('(item) => html`<li>${item.label}</li>`', "{ key: 'id' }"), {
      config: PROD_BUILD,
    });
    expect(js).toContain('"id"');
    expect(js).not.toMatch(sync);
    expect(js).not.toMatch(keyCheck);
  });

  test('a row that reads its index keeps the sync; a key function keeps the check', async () => {
    const indexed = await buildAndReadJs(app('(item, i) => html`<li>${i}: ${item.label}</li>`', "{ key: 'id' }"), {
      config: PROD_BUILD,
    });
    expect(indexed).toMatch(sync);
    expect(indexed).not.toMatch(keyCheck);
    const keyed = await buildAndReadJs(
      app('(item) => html`<li>${item.label}</li>`', '{ key: (row) => row.group.id }'),
      {
        config: PROD_BUILD,
      },
    );
    expect(keyed).not.toMatch(sync);
    expect(keyed).toMatch(keyCheck);
  });

  test('a list in a module the app loads with import() counts', async () => {
    const js = await buildAndReadJs(
      `import { mount } from 'thane';\nimport('./page.js').then((m) => mount(m.Page));\n`,
      {
        extraFiles: {
          'src/page.ts': app('(item, i) => html`<li>${i}</li>`', '{}')
            .replace('export const App', 'export const Page')
            .replace('mount(App);', ''),
        },
        config: PROD_BUILD,
      },
    );
    expect(js).toMatch(sync);
    expect(js).toMatch(keyCheck);
  });

  test('a development build keeps both', async () => {
    const js = await buildAndReadJs(app('(item) => html`<li>${item.label}</li>`', "{ key: 'id' }"));
    expect(js).toContain('syncIndexes');
    expect(js).toContain('typeof keyFnOrProp === "string"');
  });
});
