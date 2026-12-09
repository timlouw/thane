/**
 * The guide the package ships for agents: AGENTS.md, and the same text as llms.txt, the other name tools look
 * for. An agent reads it whole before it writes a line, so it has to be short, and everything in it has to be
 * true of the compiler as it is:
 *
 * - the two files hold the same text, and it stays under 2,000 words;
 * - its examples are one app, a file to a block, and the app passes the build's check, types included, with
 *   nothing reported;
 * - it has a line for every diagnostic code, with what to write instead, and it writes every export of
 *   `thane`, every function of `thane/router`, a binding of every kind, both directives, the two-way bindings,
 *   the class toggle and every event modifier. A code, an export, a kind of binding or a modifier added to the
 *   compiler fails here until the guide shows it.
 *
 * `thane init` copies the guide into a new project (scaffold.test.ts), and the package surface check
 * (scripts/check-exports.ts) finds both files in the packed tarball.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BIND_PROPERTIES, FRAMEWORK_FN, type ParserBindingKind } from '../../contracts/index.js';
import { ErrorCode } from '../errors.js';
import { EVENT_MODIFIERS } from '../utils/event-modifiers.js';
import { checkFiles, filesOfApp } from './examples.js';
import { ENTRIES, entryExports } from './package-entries.js';

const read = (name: string): string => readFileSync(join(process.cwd(), name), 'utf8').replace(/\r\n/g, '\n');

const guide = read('AGENTS.md');
const files = filesOfApp(guide);

/** The examples' TypeScript: what every template of the guide is written in */
const code = Object.entries(files)
  .filter(([path]) => path.endsWith('.ts'))
  .map(([, text]) => text)
  .join('\n');

/** What the sentences of the guide write as code: `mount()`, `.prevent`, `` when(c, html`…`) `` */
const spans = [...guide.replace(/^```\w*\n[\s\S]*?^```$/gm, '').matchAll(/``(.+?)``|`([^`\n]+)`/g)].map((match) =>
  (match[1] ?? match[2]!).trim(),
);

/** Everything the guide writes as code: its examples and its sentences' */
const written = [code, ...spans].join('\n');

/** Where two texts first differ, as a line to read; null when they are the same */
const firstDifference = (a: string, b: string): string | null => {
  const [left, right] = [a.split('\n'), b.split('\n')];
  const at = left.findIndex((line, i) => line !== right[i]);
  if (at === -1 && left.length === right.length) return null;
  const line = at === -1 ? left.length : at;
  return `line ${line + 1}: ${JSON.stringify(left[line] ?? null)} and ${JSON.stringify(right[line] ?? null)}`;
};

describe('the guide for agents', () => {
  test('llms.txt holds the same text as AGENTS.md (copy the one over the other)', () => {
    expect(firstDifference(guide, read('llms.txt'))).toBeNull();
  });

  test('it is short enough to be read whole at the start of every task: 2,000 words at most', () => {
    expect(guide.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(2000);
  });

  test('its examples are one app, which passes the check with its types and nothing reported', async () => {
    expect(Object.keys(files)).toContain('src/main.ts');
    expect(await checkFiles(files)).toBe('');
  }, 60_000);

  test('every diagnostic code has its line, in order: the code, what is wrong, and what to write instead', () => {
    const lines = guide.split('\n').filter((line) => /^- THANE\d{3}\b/.test(line));
    expect(lines.map((line) => line.slice(2, 10))).toEqual(Object.values(ErrorCode).sort());
    expect(lines.filter((line) => !/^- THANE\d{3} \S.*: \S/.test(line))).toEqual([]);
  });

  test('every export of thane, and every function of thane/router, is written in it', () => {
    const thane = entryExports(ENTRIES['thane']!);
    const router = entryExports(ENTRIES['thane/router']!);
    const names = [...thane.values, ...thane.types, ...router.values];
    expect(names.length).toBeGreaterThan(30);
    expect(names.filter((name) => !new RegExp(`(?<![\\w.])${name}\\b`).test(written))).toEqual([]);
  });

  test('its templates have a binding of every kind', () => {
    // How each kind of binding the parser knows is written. A kind added to the compiler has no line here, which
    // fails the type check: give it one, and an example in the guide
    const shown: Record<ParserBindingKind, RegExp> = {
      text: />[^<>`]*\$\{(?!when\(|repeat\()/,
      attr: /\s(?!style=)[a-z][\w-]*="?[^"<>`]*\$\{/,
      style: /\sstyle="?[^"<>`]*\$\{/,
      event: /\s@[a-z]+[\w.]*=\$\{/,
      ref: /<[a-z][\w-]* \$\{\w+\}/,
      whenElse: new RegExp(`\\$\\{${FRAMEWORK_FN.WHEN}\\(`),
      repeat: new RegExp(`\\$\\{${FRAMEWORK_FN.REPEAT}\\(`),
    };
    const missing = Object.entries(shown)
      .filter(([, pattern]) => !pattern.test(code))
      .map(([kind]) => kind);
    expect(missing).toEqual([]);
  });

  test('and each directive of an attribute: the two-way bindings and the class toggle', () => {
    const directives = [...BIND_PROPERTIES.map((property) => `bind:${property}=\${`), ' class:'];
    expect(directives.filter((directive) => !code.includes(directive))).toEqual([]);
    // In its sentences too, where the guide says what each takes
    expect(BIND_PROPERTIES.filter((property) => !spans.includes(`bind:${property}`))).toEqual([]);
  });

  test('every event modifier is written in it: in a sentence, or on an event of an example', () => {
    const missing = EVENT_MODIFIERS.filter(
      (modifier) => !spans.includes(`.${modifier}`) && !new RegExp(`\\s@[a-z]+[\\w.]*\\.${modifier}[.=]`).test(code),
    );
    expect(missing).toEqual([]);
  });
});

describe('a page that is one app', () => {
  const page = (...blocks: string[]): string => blocks.map((block) => `${block}\n`).join('\ntext between\n\n');

  test('each ts and css block is the file its first line names, under src', () => {
    expect(
      filesOfApp(
        page(
          '```ts\n// main.ts\nimport { a } from "./app/a.js";\n\nconsole.log(a);\n```',
          '```ts\n// app/a.ts\nexport const a = `one`;\n```',
          '```css\n/* app/a.component.css */\np {\n  margin: 0;\n}\n```',
          '```text\nnot a file\n```',
        ),
      ),
    ).toEqual({
      'src/main.ts': 'import { a } from "./app/a.js";\n\nconsole.log(a);\n',
      'src/app/a.ts': 'export const a = `one`;\n',
      'src/app/a.component.css': 'p {\n  margin: 0;\n}\n',
    });
  });

  test('a block without its name, or a second block of one file, is an error: no example goes unchecked', () => {
    expect(() => filesOfApp(page('```ts\nconst a = 1;\n```'))).toThrow(
      'A `ts` block has to start with the name of its file, and starts: const a = 1;',
    );
    expect(() => filesOfApp(page('```css\np {}\n```'))).toThrow('A `css` block has to start with the name of its file');
    expect(() => filesOfApp(page('```ts\n// a.ts\n```', '```ts\n// a.ts\n```'))).toThrow(
      'Two blocks are the file a.ts',
    );
  });

  test('the files are checked as a project: what the build prints for them, or nothing', async () => {
    const main = "import { defineComponent, html, mount } from 'thane';\nimport { count } from './app/store.js';\n";
    const app = (read: string): Record<string, string> => ({
      'src/main.ts': `${main}\nexport const App = defineComponent(() => html\`<p>\${${read}}</p>\`);\nmount(App);\n`,
      'src/app/store.ts': "import { signal } from 'thane';\n\nexport const count = signal(0);\n",
    });
    expect(await checkFiles(app('count()'))).toBe('');
    expect(await checkFiles(app('count'))).toStartWith('src/main.ts:4:52 - error THANE414: ');
    expect(checkFiles({ 'src/app/store.ts': '' })).rejects.toThrow('The files have no src/main.ts, the entry');
  }, 60_000);
});
