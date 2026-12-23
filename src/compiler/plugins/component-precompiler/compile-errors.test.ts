/**
 * How a component the compiler cannot process is reported: the build fails with what is wrong, and the logger
 * prints the diagnostic once, in the one shape every diagnostic has: where, what is wrong, what to write
 * instead, and the link to the code's entry in the docs.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { runBuild } from '../../cli/build.js';
import {
  createTempProject,
  createTestBuildConfig,
  removeTempProject,
  type TempProject,
} from '../../testing/build-project.js';

const plain = (value: unknown): string => String(value).replace(/\x1b\[[0-9;]*m/g, '');

let project: TempProject | null = null;

afterEach(async () => {
  if (project) await removeTempProject(project);
  project = null;
});

/** Build `source` as src/main.ts; returns the rejection message and every console.error line. */
const buildFailing = async (source: string) => {
  project = await createTempProject(source);
  const errors: string[] = [];
  const saved = { log: console.log, info: console.info, error: console.error, warn: console.warn };
  console.log = () => {};
  console.info = () => {};
  console.warn = () => {};
  console.error = (...a: unknown[]) => errors.push(a.map(plain).join(' '));
  let outcome = 'resolved';
  try {
    await runBuild(createTestBuildConfig(project, { strictTypeCheck: false }));
  } catch (error) {
    outcome = error instanceof Error ? error.message : String(error);
  } finally {
    Object.assign(console, saved);
  }
  return { outcome, errors };
};

const COLON_ATTRIBUTE = [
  "import { defineComponent, mount } from 'thane';",
  "export const App = defineComponent(() => ({ template: html`<img :src=${'a.png'}>` }));",
  "mount(App, { target: document.getElementById('app')! });",
  '',
].join('\n');

describe('a component the compiler cannot process', () => {
  test('fails the build with what is wrong, and prints the diagnostic once, at the attribute', async () => {
    const r = await buildFailing(COLON_ATTRIBUTE);
    expect(r.outcome).toStartWith('Build failed: Build failed with 1 error:');
    expect(r.outcome).toContain(
      '[plugin: component-compiler] THANE006: `:src` is not a binding: the `:` prefix means nothing in a template.',
    );
    const printed = r.errors.filter((line) => line.includes('THANE006'));
    expect(printed).toHaveLength(1);
    expect(printed[0]!.replace(/^\.tmp-thane-\w+/, '<project>').split('\n')).toEqual([
      '<project>/src/main.ts:2:65 - error THANE006: `:src` is not a binding: the `:` prefix means nothing in a template.',
      '  fix: Write `src=${…}`.',
      '  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane006',
    ]);
  }, 60000);

  test('with more mistakes than one prints each of them, in the order of the file, and those of every component', async () => {
    const r = await buildFailing(
      [
        "import { defineComponent, html, mount, signal } from 'thane';",
        'const on = signal(true);',
        "export const One = defineComponent(() => html`<img :src=${'a.png'}><p className=${'b'} @keyDown=${on(false)}>x</p>`);",
        'export const Two = defineComponent(() => html`<p style:width=${"1px"}>${on() ? "a" : "b"}</p>`);',
        'mount(One);',
        'mount(Two, { target: document.body });',
        '',
      ].join('\n'),
    );
    const printed = r.errors.flatMap(
      (line) => /main\.ts:(\d+:\d+) - error (THANE\d+: `[^`]+`)/.exec(line)?.slice(1) ?? [],
    );
    expect(printed).toEqual([
      ...['3:52', 'THANE006: `:src`'],
      ...['3:71', 'THANE006: `className`'],
      ...['3:88', 'THANE015: `@keyDown`'],
      ...['4:50', 'THANE006: `style:width`'],
    ]);
    expect(r.outcome).toStartWith('Build failed: Build failed with 4 errors:');
  }, 60000);
});

describe('what a tag holds that does nothing', () => {
  /** Each template of a component of its own, and what the build says of it: the code, what is wrong and the fix */
  const REFUSED: Record<string, string> = {
    '<p @keyDown=${go}>x</p>':
      'THANE015 `@keyDown` names no event of the browser, so its handler is never called. Write `@keydown`.',
    '<p @doubleclick=${go}>x</p>':
      'THANE015 `@doubleclick` names no event of the browser, so its handler is never called. Write `@dblclick`.',
    '<p onDoubleClick=${go}>x</p>':
      'THANE006 `onDoubleClick=${…}` binds no handler: the browser runs the text of this attribute as a script. Write `@dblclick=${handler}`.',
    '<input onChange=${go} />':
      'THANE006 `onChange=${…}` binds no handler: the browser runs the text of this attribute as a script. ' +
      'Write `bind:value=${signal}`, or `@input=${handler}`: `@change` runs when the field is left.',
    '<input type="checkbox" onChange=${go} />':
      'THANE006 `onChange=${…}` binds no handler: the browser runs the text of this attribute as a script. Write `@change=${handler}`.',
    '<p style:width=${text()}>x</p>':
      'THANE006 `style:width` on `<p>` is no binding: it is how another framework writes one. Write `style="width: ${value()}"`.',
    '<p class="a ${text()}" class:on=${on()}>x</p>':
      "THANE017 `class` and `class:on` are both bound on `<p>`, and each write of `class` removes the other's. " +
      "Write one: `class=\"a ${text()} ${on() ? 'on' : ''}\"`.",
  };
  /** Ones that work, close to those */
  const BUILT = [
    '<p @keydown=${go} @focusin=${go} @tap=${go}>x</p>',
    // A custom element names its own events
    '<x-field @keyDown=${go}></x-field>',
    '<p class="a b" class:on=${on()} class:off=${!on()}>x</p>',
    '<p style="width: ${text()}">x</p>',
  ];

  test('is refused, with what to write, and what is close to it builds', async () => {
    const templates = [...Object.keys(REFUSED), ...BUILT];
    const r = await buildFailing(
      `import { defineComponent, html, mount, signal } from 'thane';
const on = signal(true);
const text = signal('');
const go = () => {};
${templates.map((template, i) => `const Part${i} = defineComponent(() => html\`${template}\`);\n`).join('')}
const App = defineComponent(() => html\`${templates.map((_, i) => `\${Part${i}()}`).join('')}\`);
mount(App);
`,
    );
    const printed = r.errors.flatMap((line) => {
      const [first = '', fix = ''] = line.split('\n');
      const at = /main\.ts:(\d+):\d+ - error (THANE\d+): (.*)$/.exec(first);
      return at ? [`${templates[Number(at[1]) - 5]} → ${at[2]} ${at[3]} ${fix.replace('  fix: ', '')}`] : [];
    });
    expect(printed).toEqual(Object.entries(REFUSED).map(([template, said]) => `${template} → ${said}`));
  }, 60000);
});
