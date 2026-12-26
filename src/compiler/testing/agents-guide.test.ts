/**
 * The guide the package ships for agents, AGENTS.md. An agent reads it whole before it writes a line, so it has
 * to be short, and everything in it has to be true of the compiler as it is:
 *
 * - it stays under 3,000 words;
 * - its examples are one app, a file to a block, and the app passes the build's check, types included, with
 *   nothing reported;
 * - it has a line for every diagnostic code but the rare ones, with what to write instead, and it writes every
 *   export of `thane`, every function of `thane/router`, a binding of every kind, both directives, the two-way
 *   bindings, the class toggle and every event modifier. A code, an export, a kind of binding or a modifier added
 *   to the compiler fails here until the guide shows it.
 *
 * - what it says of a project is what `thane init` writes, and its server serves a build.
 * - the skill, skills/thane/SKILL.md, has the same text.
 *
 * `thane init` copies the guide into a new project (scaffold.test.ts), and the package surface check
 * (scripts/check-exports.ts) finds it in the packed tarball.
 */
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { BIND_PROPERTIES, FRAMEWORK_FN, type ParserBindingKind } from '../../contracts/index.js';
import { bunVersion } from '../cli/own-package.js';
import { initProject } from '../cli/scaffold.js';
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

describe('the guide for agents', () => {
  test('it is short enough to be read whole at the start of every task: 3,000 words at most', () => {
    expect(guide.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(3000);
  });

  test('its examples are one app, which passes the check with its types and nothing reported', async () => {
    expect(Object.keys(files)).toContain('src/main.ts');
    expect(await checkFiles(files)).toBe('');
  }, 60_000);

  /**
   * The codes without a line: mistakes no session made, whose message says what to write. A code added to the
   * compiler gets a line, or its place here
   */
  const RARE = [
    ...['THANE011', 'THANE012', 'THANE013', 'THANE018', 'THANE200', 'THANE202', 'THANE203', 'THANE405', 'THANE408'],
    ...['THANE411', 'THANE415', 'THANE426', 'THANE429', 'THANE431', 'THANE432', 'THANE437', 'THANE438'],
  ];

  test('every other diagnostic code has its line, in order: the code, what is wrong, and what to write instead', () => {
    const lines = guide.split('\n').filter((line) => /^- THANE\d{3}\b/.test(line));
    const codes = lines.map((line) => line.slice(2, 10));
    expect(codes).toEqual([...codes].sort());
    expect([...codes, ...RARE].sort()).toEqual(Object.values(ErrorCode).sort());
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

describe('what the guide says of a project', () => {
  /** The guide's one block in `language` */
  const block = (language: string): string => {
    const found = [...guide.matchAll(new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)^\`\`\`$`, 'gm'))];
    expect(found.length).toBe(1);
    return found[0]![1]!;
  };

  test('its scripts and its files are those of thane init, and its Bun is the one this Thane builds with', () => {
    const root = mkdtempSync(join(tmpdir(), 'thane-guide-'));
    try {
      const written = initProject(join(root, 'app'));
      const made = JSON.parse(readFileSync(join(root, 'app', 'package.json'), 'utf8')) as { scripts: object };
      expect(JSON.parse(block('json'))).toEqual(made.scripts);
      const listed = block('text');
      for (const file of ['package.json', 'tsconfig.json', '.gitignore', 'index.html', 'src/main.ts']) {
        expect(written).toContain(file);
        expect(listed).toContain(`${file} `);
      }
      expect(listed).toContain(
        readFileSync(join(root, 'app', 'tsconfig.json'), 'utf8')
          .replace(/\s+/g, ' ')
          .trim(),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
    expect([...guide.matchAll(/\bbun@([\d.]+)/g)].map((match) => match[1])).toEqual([bunVersion()]);
  });

  test('the skill has the same text: bun scripts/skill.ts writes it', () => {
    const [, about, text = ''] = read('skills/thane/SKILL.md').split(/^---\n/m);
    expect(about).toMatch(/^name: thane\ndescription: \S.*\n$/);
    // Under a line that keeps an agent from reading the two
    expect(text).toMatch(/^\nThis is the installed package's `AGENTS\.md`[^\n]*\n\n# Thane\n/);
    expect(text.slice(text.indexOf('# Thane\n'))).toBe(guide);
  });

  test('its server gives each file, page and unknown path of a build the answer a host gives', async () => {
    const root = mkdtempSync(join(tmpdir(), 'thane-guide-'));
    const files = {
      'server.js': block('js'),
      'secret.txt': 'not of the site',
      'dist/index.html': 'root',
      'dist/users/index.html': 'users',
      'dist/main-4mxt9xdw.js': 'script',
      'dist/favicon.svg': '<svg/>',
    };
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    // Port 0 is one that is free, which the server itself does not print
    const run = 'const serve = Bun.serve; Bun.serve = (o) => { const s = serve(o); console.log(s.port); return s; };';
    writeFileSync(join(root, 'run.js'), `${run}\nawait import('./server.js');\n`);
    const server = Bun.spawn([process.execPath, 'run.js'], {
      cwd: root,
      env: { ...process.env, PORT: '0' },
      stdout: 'pipe',
    });
    try {
      const { value } = await server.stdout.getReader().read();
      const get = async (path: string, Accept = 'text/html,*/*;q=0.8') => {
        const address = `http://localhost:${new TextDecoder().decode(value).trim()}${path}`;
        const answer = await fetch(address, { headers: { Accept } });
        return [answer.status, answer.headers.get('Cache-Control'), await answer.text()];
      };
      expect(await get('/')).toEqual([200, 'no-cache', 'root']);
      expect(await get('/users')).toEqual([200, 'no-cache', 'users']);
      expect(await get('/users/')).toEqual([200, 'no-cache', 'users']);
      expect(await get('/users/7')).toEqual([200, 'no-cache', 'root']);
      expect(await get('/main-4mxt9xdw.js')).toEqual([200, 'max-age=31536000, immutable', 'script']);
      expect(await get('/favicon.svg')).toEqual([200, 'no-cache', '<svg/>']);
      expect(await get('/users/jane.doe')).toEqual([200, 'no-cache', 'root']);
      expect(await get('/main-0ld0ld00.js', '*/*')).toEqual([404, 'no-cache', 'root']);
      expect((await get('/api/users'))[0]).toBe(501);
      for (const path of ['/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/%2e%2e%2fsecret.txt']) {
        expect((await get(path))[2]).toBe('root');
      }
    } finally {
      server.kill();
      await server.exited;
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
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
