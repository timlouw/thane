/**
 * THANE437 (no-dead-link): a link or a `navigate()` to a path that no route has is reported once, at the link, and
 * a link that some route may have, or that the browser follows, never. Each case is a project of its own, checked
 * as `thane check` checks it.
 */
import { describe, expect, test } from 'bun:test';
import { checkExample, checkFiles, filesOfExample } from '../../testing/examples.js';

const DOCS = '  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane437';
const ADD = 'Correct the path, or add its route: a link that something else than the app answers has `rel="external"`.';

const at = (where: string, message: string, fix = ADD): string =>
  `src/main.ts:${where} - error THANE437: ${message}\n  fix: ${fix}\n${DOCS}`;
const none = (where: string, path: string, from = ''): string =>
  at(where, `No route of the app has the path \`${path}\`${from}.`);
/** What the report adds when the path is not written in the link itself */
const LINK = ', which the link on line 5 goes to';

const PAGE = "{ component: () => import('./page.js').then((m) => m.Page) }";
const ROUTES = `
// page.ts
import { definePage, html } from 'thane';
export const Page = definePage('/about', () => html\`<p>About</p>\`);
// other.ts
import { defineComponent, html } from 'thane';
export const Other = defineComponent(() => html\`<p>Other</p>\`);
// routes.ts
import { defineRoutes } from 'thane/router';
const other = { component: () => import('./other.js').then((m) => m.Other) };
export const router = defineRoutes({
  '/': other,
  '/about': ${PAGE},
  '/users/:id': other,
  '/users/:id/posts/:post': other,
  '/shop/:category/edit': other,
  notFound: other,
});
`;

/** What the check prints for a shell whose template is `markup`: its first line is the fifth of the file */
const check = (markup: string, { before = '', routes = ROUTES } = {}): Promise<string> =>
  checkExample(
    `import { mount, defineComponent, signal, html } from 'thane';
import { navigate, href } from 'thane/router';
${routes ? "import { router } from './routes.js';" : ''}
${before}
const Shell = defineComponent(() => ({ template: html\`${markup}\` }));
${routes ? 'mount(Shell, { routes: router });' : 'mount(Shell);'}
export const kept = [navigate, href, signal];
${routes}`,
  );

const withoutEntry = ({ 'src/main.ts': _entry, ...others }: Record<string, string>): Record<string, string> => others;

/** The column of the first character of the template */
const FIRST = 55;
const column = (text: string, markup: string): number => FIRST + markup.indexOf(text);

describe('a link to a path that no route has', () => {
  test('is reported where the path is written: in the link, around a value, and in a const', async () => {
    const markup =
      '<a href="/abuot">A</a><a href=\'/users\'>B</a><a href=/nope>C</a>' +
      '<a href="/s?a=1&amp;b=${id()}">S</a>' +
      '<a href="/usres/${id()}">D</a><a href=${`/shop/${id()}/new`}>E</a><a href=${to}>F</a>';
    const before = "const id = signal('7'); const to = '/from-a-const';";
    expect(await check(markup, { before })).toBe(
      [
        none(`4:${before.indexOf("'/from") + 1}`, '/from-a-const', LINK),
        none(`5:${column('/abuot', markup)}`, '/abuot'),
        none(`5:${column('/users', markup)}`, '/users'),
        none(`5:${column('/nope', markup)}`, '/nope'),
        none(`5:${column('/s?a', markup)}`, '/s?a=1&amp;b=…'),
        none(`5:${column('/usres', markup)}`, '/usres/…'),
        none(`5:${column('`/shop', markup)}`, '/shop/…/new'),
      ].join('\n'),
    );
  }, 60000);

  test('is found in one branch of a choice, and in a list of links the file writes out', async () => {
    const markup = "<a href=${on() ? '/about' : '/nope'}>A</a><a href=${links[0].to}>B</a>";
    const before = "const on = signal(true); const links = [{ to: '/gone' }] as const;";
    expect(await check(markup, { before })).toBe(
      [none(`4:${before.indexOf("'/gone") + 1}`, '/gone', LINK), none(`5:${column("'/nope", markup)}`, '/nope')].join(
        '\n',
      ),
    );
  }, 60000);

  test("a route's pattern is no address: the message names href()", async () => {
    const markup = '<a href="/users/:id">A</a>';
    expect(await check(markup)).toBe(
      at(
        `5:${column('/users', markup)}`,
        '`/users/:id` is the pattern of a route, and no address.',
        "Give a value for each parameter: `href('/users/:id', { … })`, from `thane/router`.",
      ),
    );
  }, 60000);

  test('navigate() with a path whose parameter would hold a slash, and with one that TypeScript refuses itself', async () => {
    const before = "const go = () => { navigate('/users/7/nope'); navigate('/nope'); }; export { go };";
    expect(await check('<p>x</p>', { before })).toBe(
      [
        none(`4:${before.indexOf("'/users") + 1}`, '/users/7/nope'),
        none(`4:${before.indexOf("'/nope") + 1}`, '/nope'),
      ].join('\n'),
    );
  }, 60000);
});

/** The paths a check reports, each with the line it is written on and what goes to it */
const reported = (output: string): string[] =>
  [...output.matchAll(/^(\S+):\d+ - error (\w+): (.*)$/gm)].map(([, where, code, message]) =>
    code === 'THANE437' ? `${where} ${message!.replace('No route of the app has the path ', '')}` : message!,
  );

describe('a path is judged where it is written, whatever takes it to the link', () => {
  /** Each way to a link, whose path is `/nope`, on a line of its own from the fourth on */
  const ways: [way: string, declared: string, markup: string][] = [
    ['a let', "let to = '/nope'; if (signal(1)() > 2) to = '/about';", '<a href=${to}>A</a>'],
    ['what a let is given later', "let to = '/about'; if (signal(1)() > 2) to = '/nope';", '<a href=${to}>A</a>'],
    ['an object', "const PATHS = { a: '/about', b: '/nope' };", '<a href=${PATHS.b}>A</a>'],
    ['any member of it', "const PATHS = { a: '/about', b: '/nope' };", '<a href=${PATHS[key()]}>A</a>'],
    ['a spread', "const more = { b: '/nope' }; const PATHS = { a: '/about', ...more };", '<a href=${PATHS.b}>A</a>'],
    [
      'a list and its rows',
      "const LINKS = [{ to: '/about' }, { to: '/nope' }];",
      '${repeat(LINKS, (link) => html`<a href=${link.to}>A</a>`)}',
    ],
    [
      'a value taken apart',
      "const LINKS = [{ to: '/about' }, { to: '/nope' }]; const [, { to }] = LINKS as [{ to: string }, { to: string }];",
      '<a href=${to}>A</a>',
    ],
    ['a signal', "const to = signal('/nope');", '<a href=${to()}>A</a>'],
    [
      'what a signal is written',
      "const to = signal('/about'); export const go = () => to('/nope');",
      '<a href=${to()}>A</a>',
    ],
    [
      'a computed',
      "const on = signal(1); const to = computed(() => (on() ? '/about' : '/nope'));",
      '<a href=${to()}>A</a>',
    ],
    ['a function', "const to = () => '/nope';", '<a href=${to()}>A</a>'],
    [
      'an argument of that call',
      "function to(path: string) { return path; } export const other = to('/other');",
      "<a href=${to('/nope')}>A</a>",
    ],
    [
      "a component's props",
      'const Card = defineComponent<{ to: string }>(({ props }) => html`<a href=${props.to}>A</a>`);',
      "${Card({ to: '/nope' })}",
    ],
    ['texts that are added up', "const at = '/no'; const to = at + 'pe';", '<a href=${to}>A</a>'],
    ['a test for whether it is there', "const to: string = '/nope';", '${when(to, html`<a href=${to}>A</a>`)}'],
  ];
  for (const [way, declared, markup] of ways) {
    test(
      way,
      async () => {
        const source = `import { mount, defineComponent, signal, computed, repeat, when, html } from 'thane';
import { router } from './routes.js';
export const kept = [signal, computed, repeat, when]; export const key = signal<'a' | 'b'>('a');
${declared}
const Shell = defineComponent(() => ({ template: html\`${markup}\` }));
mount(Shell, { routes: router });
${ROUTES}`;
        const [found, ...more] = reported(await checkExample(source));
        expect(found).toMatch(/^src\/main\.ts:[45] `\/nope`/);
        expect(more).toEqual([]);
      },
      60000,
    );
  }

  test('in another file, which the report names, through a re-export, a default export and a namespace', async () => {
    const more = `
// links.ts
export const LINKS = { about: '/abuot' };
export default '/gone';
// index.ts
export * from './links.js';
export { LINKS as PATHS } from './links.js';
// card.ts
import { defineComponent, html } from 'thane';
export const Card = defineComponent<{ link: { to: string } }>(({ props }) => html\`<a href=\${props.link.to}>A</a>\`);
`;
    const before =
      "import { PATHS } from './index.js'; import gone, * as links from './links.js'; import { Card } from './card.js';";
    const markup =
      "<a href=${PATHS.about}>A</a><a href=${gone}>B</a><a href=${links.LINKS.about}>C</a>${Card({ link: { to: '/no-card' } })}";
    expect(reported(await check(markup, { before, routes: ROUTES + more }))).toEqual([
      'src/links.ts:1 `/abuot`, which the link in src/main.ts:5 goes to.',
      'src/links.ts:2 `/gone`, which the link in src/main.ts:5 goes to.',
      'src/main.ts:5 `/no-card`, which the link in src/card.ts:2 goes to.',
    ]);
  }, 60000);

  test('once, where a type that takes only the paths of the app refuses it as well', async () => {
    const before = "import type { RoutePaths } from 'thane'; const links: { to: RoutePaths }[] = [{ to: '/nope' }];";
    expect(reported(await check('<a href=${links[0]!.to}>A</a>', { before }))).toEqual([
      'src/main.ts:4 `/nope`, which the link on line 5 goes to.',
    ]);
  }, 60000);

  test('navigate(): a path in a const, and what to write for one that is any text', async () => {
    const before =
      "const to = '/users/7/nope'; const links = { about: '/about' }; export const go = () => { navigate(to); navigate(links.about); };";
    expect(reported(await check('<p>x</p>', { before }))).toEqual([
      'src/main.ts:4 `/users/7/nope`, which `navigate()` on line 4 goes to.',
      "Argument of type 'string' is not assignable to a path of the app's routes: a `string` may be any text. Write " +
        '`as const` after the object or the list that holds the path, or declare what holds it as `RoutePaths`, from ' +
        "'thane'.",
    ]);
  }, 60000);
});

describe('no report', () => {
  test('of a path that a test keeps from the link, or that goes somewhere else', async () => {
    const before = [
      "import { computed, repeat, when } from 'thane';",
      "const LINKS = [{ to: '/about', out: false }, { to: '/api/export', out: true }];",
      "const first = () => { const link = LINKS[1]!; if (link.out) return '#'; return link.to; };",
      'const { to, out } = LINKS[1]!; const isOut = computed(() => out);',
      "let kind = 'a'; if (first() > '') kind = 'b'; const byKind = () => { switch (kind) { case 'a': return '/about'; default: return kind; } };",
      "const url = (path: string) => path; export const load = () => fetch(url('/api/users'));",
      'const Card = defineComponent<{ to: string; out: boolean }>(({ props }) => { const hides = computed(() => props.out); return html`${when(hides(), html`<p>x</p>`, html`<a href=${props.to}>A</a>`)}`; });',
    ].join(' ');
    const markup =
      '${repeat(LINKS, (link) => html`<li>${when(link.out, html`<p>x</p>`, html`<a href=${link.to}>A</a>`)}</li>`)}' +
      "${repeat(LINKS, (link) => html`<li><a href=${link.out ? '#' : link.to}>A</a></li>`)}" +
      '<a href=${first()}>A</a>${when(!isOut(), html`<a href=${to}>A</a>`)}<a href=${byKind()}>A</a>' +
      '${repeat(LINKS.filter((link) => !link.out), (link) => html`<li><a href=${link.to}>A</a></li>`)}' +
      "<a href=${url('/about')}>A</a>" +
      "${Card({ to: '/api/export', out: true })}";
    expect(await check(markup, { before })).toBe('');
  }, 60000);

  test('of a link that a route has, or may have', async () => {
    expect(
      await check(
        '<a href="/">A</a><a href="/about/">B</a><a href="/about?tab=1#top">C</a><a href="/users/7">D</a>' +
          '<a href="/users/${id()}/posts/${n}">E</a><a href=${`/users/${id()}`}>F</a><a href=${any}>G</a>' +
          "<a href=${href('/users/:id', { id: 7 })}>H</a><a href=${on() ? '/about' : undefined}>I</a>" +
          '<a href="/${id()}">J</a><a href="/users/${id()}?tab=${n}">K</a><a href="${base}/x">L</a>',
        {
          before:
            "const id = signal('7'); const on = signal(true); const n = 1; const any = String(Math.random()); const base: string = '';",
        },
      ),
    ).toBe('');
  }, 60000);

  test('of a link the browser follows: another site, a section, a file, a download, rel="external"', async () => {
    expect(
      await check(
        '<a href="https://example.com/nope">A</a><a href="//cdn.example.com/x">B</a><a href="#top">C</a>' +
          '<a href="mailto:a@example.com">D</a><a href="/report.pdf">E</a><a href="/api/export" download>F</a>' +
          '<a href="/api/login" rel="external">G</a><a href="/api/a" rel="noopener external">H</a><a>I</a>' +
          '<a href="/caf%C3%A9">J</a><a href="/a&amp;b">J</a><a href=${\`/caf%C3%A9/${7}\`}>J</a><a href="nope">J</a><link rel="canonical" href="/nope"><!-- <a href="/nope">K</a> --><a data-href="/nope">L</a>',
      ),
    ).toBe('');
  }, 60000);

  test('of a file that only another app of the same tsconfig.json has, nor in an app without routes beside one', async () => {
    const other = `
// other-app.ts
import { mount, defineComponent, html } from 'thane';
mount(defineComponent(() => html\`<a href="/nope">A</a>\`));
`;
    expect(await check('<a href="/about">A</a>', { routes: ROUTES + other })).toBe('');
    expect(
      await checkFiles({
        'src/main.ts':
          'import { mount, defineComponent, html } from \'thane\';\nconst Shell = defineComponent(() => html`<a href="/nope">A</a>`);\nmount(Shell);\n',
        ...withoutEntry(filesOfExample(ROUTES)),
      }),
    ).toBe('');
  }, 60000);

  test('in an app without a route table', async () => {
    expect(await check('<a href="/nope">A</a>', { routes: '' })).toBe('');
  }, 60000);
});

/** `ROUTES` with its table written in another way */
const tableOf = (table: string, before = ''): string => `
// page.ts
import { definePage, html } from 'thane';
export const Page = definePage('/about', () => html\`<p>About</p>\`);
// other.ts
import { defineComponent, html } from 'thane';
export const Other = defineComponent(() => html\`<p>Other</p>\`);
// paths.ts
export const PATHS = { home: '/', user: '/users/:id' } as const;
// admin-routes.ts
const other = { component: () => import('./other.js').then((m) => m.Other) };
export const adminRoutes = { '/admin': other, '/admin/:section': other };
// routes.ts
import { defineRoutes } from 'thane/router';
import { PATHS } from './paths.js';
import { adminRoutes } from './admin-routes.js';
const other = { component: () => import('./other.js').then((m) => m.Other) };
${before}
export const router = defineRoutes(${table});
`;

describe('the routes of a table that is not written out in one place', () => {
  const links = '<a href="/about">A</a><a href="/users/7">B</a><a href="/admin/logs">C</a>';

  test('are known: a path that is a constant, the routes of another file, a table in a const', async () => {
    const markup = `${links}<a href="/nope">D</a>`;
    const report = none(`5:${column('/nope', markup)}`, '/nope');
    const entries = `'/about': ${PAGE}, [PATHS.home]: other, [PATHS.user]: other, ...adminRoutes, notFound: other`;
    const [written, held] = await Promise.all([
      check(markup, { routes: tableOf(`{ ${entries} }`) }),
      check(markup, { routes: tableOf('table', `const table = { ${entries} };`) }),
    ]);
    expect(written).toBe(report);
    expect(held).toBe(report);
  }, 60000);

  test('are any path where only the running code knows them: no link and no navigate() is refused', async () => {
    expect(
      await check(`${links}<a href="/nope">D</a>`, {
        before: "export const go = () => navigate('/anything');",
        routes: tableOf(
          "{ '/': other, ...made(), notFound: other }",
          "const made = () => Object.fromEntries(['/x'].map((path) => [path, other]));",
        ),
      }),
    ).toBe('');
  }, 60000);
});

test('`lint` sets its severity, and turns it off', async () => {
  const source = `import { mount, defineComponent, html } from 'thane';
import { router } from './routes.js';
const Shell = defineComponent(() => html\`<a href="/nope">A</a>\`);
mount(Shell, { routes: router });
${ROUTES}`;
  expect(await checkExample(source, { lint: { THANE437: 'off' } })).toBe('');
  expect(await checkExample(source, { lint: { THANE437: 'warning' } })).toContain('warning THANE437');
}, 60000);
