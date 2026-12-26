/**
 * Code means the same however it is laid out: a space or a comment before a bracket, a type in angle brackets,
 * parentheses, `as`, `satisfies` and `!` change nothing that runs. So each way of writing here is compiled to what the
 * plain one is, and a rule reads a file whichever of them it holds.
 */
import { describe, expect, test } from 'bun:test';
import { transformDefineComponentSource } from '../plugins/reactive-binding-compiler/index.js';
import { buildAndReadJs } from './build-project.js';

const compile = (content: string, before = ''): string => {
  const source = `import { defineComponent, html, signal, when, repeat, type Fragment } from 'thane';
${before}
export const App = defineComponent(() => {
  const open = signal(false);
  const n = signal(1);
  const rows = signal([{ id: 1, t: 'a' }]);
  const save = () => {};
  const menu = { close: () => {} };
  return { template: html\`${content}\` };
});
`;
  return transformDefineComponentSource(source, '/virtual/ways-to-write.ts')!.replace(/[ \t]+/g, ' ');
};

const ROW = '(r) => html`<b>${r.t}</b>`';
const LIST = `<p>\${repeat(rows(), ${ROW}, { key: 'id' })}</p>`;
const YES = '<p>${when(open(), html`<b>yes</b>`)}</p>';

describe('in a template', () => {
  const ways: Array<[what: string, written: string, plain: string]> = [
    ['a space before the bracket of when()', '<p>${when (open(), html`<b>yes</b>`)}</p>', YES],
    ['a line break before it', '<p>${when\n(open(), html`<b>yes</b>`)}</p>', YES],
    ['a comment before it', '<p>${when/* ( */(open(), html`<b>yes</b>`)}</p>', YES],
    ['when() as a type', '<p>${when(open(), html`<b>yes</b>`) as never}</p>', YES],
    ['when() that satisfies a type', '<p>${when(open(), html`<b>yes</b>`) satisfies Fragment}</p>', YES],
    ['when() with a !', '<p>${when(open(), html`<b>yes</b>`)!}</p>', YES],
    ['when() in parentheses, as a type', '<p>${(when(open(), html`<b>yes</b>`) as Fragment)}</p>', YES],
    ['its template as a type', '<p>${when(open(), html`<b>yes</b>` as Fragment)}</p>', YES],
    [
      'a branch that is a when() with a space',
      '<p>${when(open(), html`<b>yes</b>`, when (n() > 1, html`<i>two</i>`) as Fragment)}</p>',
      '<p>${when(open(), html`<b>yes</b>`, when(n() > 1, html`<i>two</i>`))}</p>',
    ],
    ['a type given to repeat()', `<p>\${repeat<{ id: number; t: string }>(rows(), ${ROW}, { key: 'id' })}</p>`, LIST],
    ['a space before the bracket of repeat()', `<p>\${repeat (rows(), ${ROW}, { key: 'id' })}</p>`, LIST],
    ['repeat() as a type', `<p>\${repeat(rows(), ${ROW}, { key: 'id' }) as Fragment}</p>`, LIST],
    ['a row as a type', `<p>\${repeat(rows(), ${ROW} as Fragment, { key: 'id' })}</p>`, LIST],
    ['a key in parentheses', `<p>\${repeat(rows(), ${ROW}, { key: ('id') })}</p>`, LIST],
    ['a handler as a type', '<button @click=${save as () => void}>b</button>', '<button @click=${save}>b</button>'],
    [
      'a member over two lines',
      '<button @click=${menu\n  .close}>b</button>',
      '<button @click=${menu.close}>b</button>',
    ],
  ];
  for (const [what, written, plain] of ways) {
    test(what, () =>
      expect(compile(written).replace(/\s+/g, ' ').replace(' .', '.')).toBe(compile(plain).replace(/\s+/g, ' ')),
    );
  }

  test('a fragment, and a component call', () => {
    const before = 'const note = html`<p>hi</p>`;\nconst Card = defineComponent(() => html`<p>card</p>`);';
    const plain = compile('<div>${note}${Card()}</div>', before);
    expect(compile('<div>${note as Fragment}${(Card() as never)}</div>', before)).toBe(plain);
    expect(compile('<div>${note}${Card()}</div>', before.replace('hi</p>`', 'hi</p>` as Fragment'))).toBe(
      plain.replace('const note = ``', 'const note = `` as Fragment'),
    );
  });

  test('parentheses that say something stay', () => {
    expect(compile('<p>${(n() + 1) * 2}</p>')).toContain('(n() + 1) * 2');
    expect(compile('<p>${((n() as number) + 1) * 2}</p>')).toContain('+ 1) * 2');
    expect(compile('<button @click=${() => ({ a: n() })}>b</button>')).toContain('({ a: n() })');
  });
});

describe('in a module', () => {
  const app = (before: string, template: string): string =>
    `import { computed, css, defineComponent, html, mount, when } from 'thane';
${before}
const App = defineComponent(() => ({ template: html\`${template}\` }));
mount(App);
export const kept = [css, computed, when] as unknown[];
`;
  /** The compiled code, without what names the project's folder and its source map */
  const built = async (source: string, files: Record<string, string> = {}): Promise<string> =>
    (await buildAndReadJs(source, { extraFiles: files, config: { sourcemap: false } })).replace(/^\s*\/\/.*$/gm, '');
  const USER = '<p>${when(user, (u) => html`<b>${u.name}</b>`, { failed: html`<i>failed</i>` })}</p>';
  const load = "const load = async () => ({ name: 'Ann' });\n";

  test('an async computed with a type, a space or a comment', async () => {
    const plain = await built(app(`${load}const user = computed(async () => load());`, USER));
    expect(plain).toContain('__ac(');
    for (const written of ['computed<{ name: string }>(', 'computed (', 'computed/* c */(']) {
      const source = app(`${load}const user = ${written}async () => load());`, USER);
      expect(await built(source)).toBe(plain);
    }
  });

  test('a tag with a space or a line break', async () => {
    const plain = await built(app('', '<p>x</p>'));
    expect(await built(app('', '<p>x</p>').replace('html`', 'html `'))).toBe(plain);
    expect(await built(app('', '<p>x</p>').replace('html`', 'html\n`'))).toBe(plain);
  });

  test('a stylesheet and a fragment in a file of their own', async () => {
    const source = app("import { sheet, note } from './shared.js';\nexport { sheet };", '<div>${note}</div>');
    const shared = (text: string) => ({
      'src/shared.ts': `import { css, html, signal, type Fragment } from 'thane';\nconst n = signal(1);\n${text}`,
    });
    const plain = await built(
      source,
      shared('export const sheet = css`p { color: red }`;\nexport const note = html`<p>${n()}</p>`;\n'),
    );
    const other = await built(
      source,
      shared('export const sheet = css `p { color: red }`;\nexport const note: Fragment = html `<p>${n()}</p>`;\n'),
    );
    expect(other).toBe(plain);
  });

  test('a rule reads a file whose one call has a type or a space', async () => {
    const printed: string[] = [];
    const saved = { log: console.log, warn: console.warn, error: console.error };
    console.log = console.warn = console.error = (...args: unknown[]) => void printed.push(args.join(' '));
    try {
      const store = `import { computed, effect, signal } from 'thane';\nconst n = signal(1);\n`;
      for (const code of ['export const d = computed<number>(() => n(2));', 'effect (() => { n(n() + 1); });']) {
        await expect(
          built(app("import './store.js';", '<p>x</p>'), { 'src/store.ts': store + code }),
        ).rejects.toThrow();
      }
    } finally {
      Object.assign(console, saved);
    }
    expect(printed.join('\n')).toContain('THANE418');
    expect(printed.join('\n')).toContain('THANE435');
  });
});
