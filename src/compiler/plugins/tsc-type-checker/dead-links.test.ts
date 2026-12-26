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
const none = (where: string, path: string): string => at(where, `No route of the app has the path \`${path}\`.`);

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
  test('is reported at the path: written out, around a value, and as a value', async () => {
    const markup =
      '<a href="/abuot">A</a><a href=\'/users\'>B</a><a href=/nope>C</a>' +
      '<a href="/s?a=1&amp;b=${id()}">S</a>' +
      '<a href="/usres/${id()}">D</a><a href=${`/shop/${id()}/new`}>E</a><a href=${to}>F</a>';
    expect(await check(markup, { before: "const id = signal('7'); const to = '/from-a-const';" })).toBe(
      [
        none(`5:${column('/abuot', markup)}`, '/abuot'),
        none(`5:${column('/users', markup)}`, '/users'),
        none(`5:${column('/nope', markup)}`, '/nope'),
        none(`5:${column('/s?a', markup)}`, '/s?a=1&amp;b=…'),
        none(`5:${column('/usres', markup)}`, '/usres/…'),
        none(`5:${column('`/shop', markup)}`, '/shop/…/new'),
        none(`5:${column('to}', markup)}`, '/from-a-const'),
      ].join('\n'),
    );
  }, 60000);

  test('is found in one branch of a choice, and in a list of links the file writes out', async () => {
    const markup = "<a href=${on() ? '/about' : '/nope'}>A</a><a href=${links[0].to}>B</a>";
    expect(
      await check(markup, {
        before: "const on = signal(true); const links = [{ to: '/gone' }] as const;",
      }),
    ).toBe([none(`5:${column('on()', markup)}`, '/nope'), none(`5:${column('links', markup)}`, '/gone')].join('\n'));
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

describe('no report', () => {
  test('of a link that a route has, or may have', async () => {
    expect(
      await check(
        '<a href="/">A</a><a href="/about/">B</a><a href="/about?tab=1#top">C</a><a href="/users/7">D</a>' +
          '<a href="/users/${id()}/posts/${n}">E</a><a href=${`/users/${id()}`}>F</a><a href=${any}>G</a>' +
          "<a href=${href('/users/:id', { id: 7 })}>H</a><a href=${on() ? '/about' : undefined}>I</a>" +
          '<a href="/${id()}">J</a><a href="/users/${id()}?tab=${n}">K</a><a href="${base}/x">L</a>',
        {
          before:
            "const id = signal('7'); const on = signal(true); const n = 1; const any: string = '/x'; const base: string = '';",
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
