/**
 * What the compiler reads of the routes' heads: static values (for each route's own index.html),
 * whether an app needs head support at all, and the value types of custom fields.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createModuleResolver } from '../../utils/module-graph.js';
import { parse } from '../../typescript.js';
import { hasPlainLink, readRouteTableHeads, routePages, routeTablesOf, withHead } from './route-head.js';

let root = '';
let n = 0;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'thane-route-head-'));
  writeFileSync(join(root, 'package.json'), '{}');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A project of its own in `root`: its files, and the path of `src/routes.ts` */
const project = (files: Record<string, string>): { dir: string; routes: string } => {
  const dir = join(root, `p${n++}`);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return { dir, routes: join(dir, 'src', 'routes.ts') };
};

const read = async (routesSource: string, extra: Record<string, string> = {}) => {
  const { dir, routes } = project({ 'src/routes.ts': routesSource, ...extra });
  const [table] = await readRouteTableHeads(routes, createModuleResolver(dir));
  return table!;
};

const PAGE = "component: () => import('./page.js')";

describe('static values', () => {
  test('literals, templates, concatenation, spreads, consts in the file and imported from another', async () => {
    const table = await read(
      [
        "import { defineRoutes } from 'thane/router';",
        "import { SITE_NAME, SHARED } from './site.js';",
        "const BASE = 'https://example.com';",
        'export default defineRoutes(',
        '  {',
        `    '/': { ${PAGE}, meta: { description: \`Welcome to \${SITE_NAME}\`, ...SHARED } },`,
        `    '/about': { ${PAGE}, meta: { title: 'About ' + SITE_NAME, image: { url: '/a.png', width: 1200 } } as const },`,
        `    notFound: { ${PAGE}, meta: { title: 'Missing', robots: 'noindex' } },`,
        '  },',
        '  { meta: { siteUrl: BASE, titleTemplate: `%s | ${SITE_NAME}`, twitter: { site: SHARED.handle } } },',
        ');',
      ].join('\n'),
      {
        'src/site.ts':
          "export const SITE_NAME = 'Example';\nexport const SHARED = { handle: '@ex', locale: 'en_ZA' };\n",
      },
    );
    expect(table.site).toEqual({
      siteUrl: 'https://example.com',
      titleTemplate: '%s | Example',
      twitter: { site: '@ex' },
    });
    expect(table.routes).toEqual([
      { path: '/', meta: { description: 'Welcome to Example', handle: '@ex', locale: 'en_ZA' }, component: null },
      { path: '/about', meta: { title: 'About Example', image: { url: '/a.png', width: 1200 } }, component: null },
    ]);
    expect(table.notes).toEqual([]);
  });

  test('a value the source does not give is left out, with a note; a meta function is left to the browser', async () => {
    const table = await read(
      [
        "import { defineRoutes } from 'thane/router';",
        'const today = new Date().toISOString();',
        'export default defineRoutes({',
        `  '/': { ${PAGE}, meta: { title: 'Home', description: today } },`,
        `  '/users/:id': { ${PAGE}, meta: (route) => ({ title: route.params.id }) },`,
        `  notFound: { ${PAGE} },`,
        '});',
      ].join('\n'),
    );
    expect(table.routes).toEqual([
      { path: '/', meta: { title: 'Home' }, component: null },
      { path: '/users/:id', meta: null, component: null },
    ]);
    expect(table.notes).toEqual([
      '/: meta description not static, applied in the browser only',
      '/users/:id: its meta is computed, applied in the browser only',
    ]);
  });

  test("the file a route's component is loaded from: the first import() of its loader, as the project resolves it", async () => {
    const { dir, routes } = project({
      'src/routes.ts': [
        "import { defineRoutes } from 'thane/router';",
        "import { Missing } from './pages/missing.js';",
        "const load = () => import('./pages/team.js');",
        'export default defineRoutes({',
        "  '/': { component: () => import('./pages/home.js').then((m) => m.HomePage) },",
        "  '/about': { component: () => import('./pages/about.js').then((m) => m.AboutPage), meta: { title: 'About' } },",
        "  '/users/:id': { component: async () => (await import('./pages/home.js')).UserPage },",
        "  '/old': { redirectTo: '/' },",
        "  '/team': { component: load },",
        "  '/gone': { component: Missing },",
        "  '/lost': { component: () => import('./pages/nowhere.js').then((m) => m.LostPage) },",
        '  notFound: { component: Missing },',
        '});',
      ].join('\n'),
      'src/pages/home.ts': 'export const HomePage = 1;\nexport const UserPage = 2;\n',
      'src/pages/about.ts': 'export const AboutPage = 1;\n',
      'src/pages/team.ts': 'export const TeamPage = 1;\n',
      'src/pages/missing.ts': 'export const Missing = 1;\n',
    });
    const [table] = await readRouteTableHeads(routes, createModuleResolver(dir));
    const file = (name: string): string => join(dir, 'src', 'pages', name);
    expect(table!.routes.map((route) => [route.path, route.component && resolve(route.component)])).toEqual([
      ['/', file('home.ts')],
      ['/about', file('about.ts')],
      ['/users/:id', file('home.ts')],
      // A redirect
      ['/old', null],
      ['/team', file('team.ts')],
      // A component given itself, and a file that is not there
      ['/gone', null],
      ['/lost', null],
    ]);
    // A page has its route's file
    expect(
      routePages('<head></head>', table!).map((page) => [page.file, page.component && resolve(page.component)]),
    ).toEqual([
      ['index.html', file('home.ts')],
      ['about/index.html', file('about.ts')],
      ['old/index.html', null],
      ['team/index.html', file('team.ts')],
      ['gone/index.html', null],
      ['lost/index.html', null],
    ]);
  });

  test('custom fields: the helpers with their arguments, and functions with the type of their value', async () => {
    const table = await read(
      [
        "import { defineRoutes, metaName, metaProperty, linkTag } from 'thane/router';",
        "import type { Langs } from './types.js';",
        'export interface Local { a: string }',
        'interface Hidden { b: string }',
        'export default defineRoutes(',
        `  { '/': { ${PAGE} }, notFound: { ${PAGE} } },`,
        '  {',
        '    customMeta: {',
        "      author: metaName('author'),",
        "      fbAppId: metaProperty('fb:app_id'),",
        "      feed: linkTag('alternate', { type: 'application/rss+xml' }),",
        '      hreflang: (langs: Langs) => [],',
        '      local: (value: Local[]) => [],',
        '      plain: (value: Record<string, number>) => [],',
        '      hidden: (value: Hidden) => [],',
        '      untyped: (value) => [],',
        '    },',
        '  },',
        ');',
      ].join('\n'),
    );
    const generated = join(root, 'gen', 'routes.generated.d.ts');
    const [typed] = await readRouteTableHeads(
      table.file,
      createModuleResolver(join(table.file, '..', '..')),
      generated,
    );
    expect(typed!.custom).toEqual({
      author: { kind: 'name', id: 'author' },
      fbAppId: { kind: 'property', id: 'fb:app_id' },
      feed: { kind: 'link', rel: 'alternate', attributes: { type: 'application/rss+xml' } },
      hreflang: {
        kind: 'function',
        valueType: expect.stringMatching(/^import\('\.\.\/p\d+\/src\/types\.js'\)\.Langs$/),
      },
      local: {
        kind: 'function',
        valueType: expect.stringMatching(/^import\('\.\.\/p\d+\/src\/routes\.js'\)\.Local\[\]$/),
      },
      plain: { kind: 'function', valueType: 'Record<string, number>' },
      hidden: { kind: 'function', valueType: 'unknown' },
      untyped: { kind: 'function', valueType: 'unknown' },
    });
    expect(typed!.notes).toEqual([
      'customMeta.hidden: its value type names a type that is not exported; setMeta() takes it as unknown',
    ]);
  });
});

describe('whether an app needs head support', () => {
  const uses = async (routesSource: string, extra: Record<string, string> = {}) => {
    const { dir } = project({
      'src/main.ts': "import Routes from './routes.js';\nconsole.log(Routes);\n",
      'src/routes.ts': routesSource,
      ...extra,
    });
    return (await routeTablesOf([join(dir, 'src', 'main.ts')], dir)).usesHead;
  };
  const table = (routes: string, options = '') =>
    `import { defineRoutes } from 'thane/router';\nexport default defineRoutes({ ${routes} }${options});\n`;

  test('titles alone: no', async () => {
    expect(await uses(table(`'/': { ${PAGE}, meta: { title: 'A' } }, notFound: { ${PAGE} }`))).toBe(false);
  });

  test('any other field, options, a meta function, or setMeta anywhere the entry reaches: yes', async () => {
    expect(await uses(table(`'/': { ${PAGE}, meta: { description: 'A' } }, notFound: { ${PAGE} }`))).toBe(true);
    expect(await uses(table(`'/': { ${PAGE} }, notFound: { ${PAGE} }`, ", { meta: { titleTemplate: '%s' } }"))).toBe(
      true,
    );
    expect(await uses(table(`'/': { ${PAGE}, meta: () => ({ title: 'A' }) }, notFound: { ${PAGE} }`))).toBe(true);
    expect(
      await uses(
        table(`'/': { component: () => import('./page.js').then((m) => m.HomePage) }, notFound: { ${PAGE} }`),
        {
          'src/page.ts': "import { setMeta } from 'thane/router';\nsetMeta({ title: 'x' });\n",
        },
      ),
    ).toBe(true);
  });

  test('a table the compiler cannot read: yes', async () => {
    expect(
      await uses(
        "import { defineRoutes } from 'thane/router';\nlet t = { '/': {} };\nexport default defineRoutes(t as never);\n",
      ),
    ).toBe(true);
    // A spread of what a function gives, in the table and in a route
    expect(await uses(table(`...more(), notFound: { ${PAGE} }`))).toBe(true);
    expect(await uses(table(`'/': { ...more() }, notFound: { ${PAGE} }`))).toBe(true);
  });

  test('a table, a route and its meta in a const are read as if they stood there', async () => {
    const written = (meta: string) =>
      `import { defineRoutes } from 'thane/router';\nconst meta = ${meta};\nconst home = { ${PAGE}, meta };\n` +
      `const t = { '/': { ...home }, notFound: home } as const;\nexport default defineRoutes(t);\n`;
    expect(await uses(written("{ title: 'A' }"))).toBe(false);
    expect(await uses(written("{ title: 'A', description: 'B' }"))).toBe(true);
    // A meta that is a method is a function of the route
    expect(await uses(table(`'/': { ${PAGE}, meta() { return { title: 'A' }; } }, notFound: { ${PAGE} }`))).toBe(true);
  });

  test("another app's routes the entry does not reach: no", async () => {
    expect(
      await uses(table(`'/': { ${PAGE} }, notFound: { ${PAGE} }`), {
        'src/other/routes.ts': table(`'/': { ${PAGE}, meta: { description: 'x' } }, notFound: { ${PAGE} }`),
      }),
    ).toBe(false);
  });
});

describe('whether an app needs the guard and redirect step', () => {
  const guards = async (routesSource: string) => {
    const { dir } = project({
      'src/main.ts': "import Routes from './routes.js';\nconsole.log(Routes);\n",
      'src/routes.ts': routesSource,
    });
    return (await routeTablesOf([join(dir, 'src', 'main.ts')], dir)).usesGuards;
  };
  const table = (routes: string) =>
    `import { defineRoutes } from 'thane/router';\nexport default defineRoutes({ ${routes} });\n`;

  test('pages alone, titles and heads included: no', async () => {
    expect(await guards(table(`'/': { ${PAGE}, meta: { description: 'A' } }, notFound: { ${PAGE} }`))).toBe(false);
  });

  test('a canEnter or a redirectTo on any route, notFound included, however written: yes', async () => {
    expect(await guards(table(`'/': { ${PAGE}, canEnter: () => true }, notFound: { ${PAGE} }`))).toBe(true);
    expect(await guards(table(`'/old': { redirectTo: '/' }, notFound: { ${PAGE} }`))).toBe(true);
    expect(await guards(table(`'/': { ${PAGE} }, notFound: { redirectTo: '/' }`))).toBe(true);
    expect(await guards(table(`'/': { ${PAGE}, canEnter() { return true; } }, notFound: { ${PAGE} }`))).toBe(true);
    expect(
      await guards(`const canEnter = () => true;\n${table(`'/': { ${PAGE}, canEnter }, notFound: { ${PAGE} }`)}`),
    ).toBe(true);
  });

  test('a route is read where it is written, and what the compiler cannot read counts as a guard', async () => {
    const cases: Array<[route: string, plain: boolean, guarded: boolean]> = [
      ['{ ...r }', false, true],
      ['r', false, true],
      ['r as never', false, true],
    ];
    for (const [route, plain, guarded] of cases) {
      const routes = table(`'/': ${route}, notFound: { ${PAGE} }`);
      expect(await guards(`const r = { ${PAGE} };\n${routes}`)).toBe(plain);
      expect(await guards(`const r = { ${PAGE}, canEnter: () => true };\n${routes}`)).toBe(guarded);
      expect(await guards(`let r = { ${PAGE} };\n${routes}`)).toBe(true);
    }
    const given = "import { defineRoutes } from 'thane/router';\nexport default defineRoutes(t as never);\n";
    expect(await guards(`${given}const t = { '/': {} };\n`)).toBe(false);
    expect(await guards(`${given}let t = { '/': {} };\n`)).toBe(true);
  });
});

describe('a table that is not one of the project’s', () => {
  test('routes from a package may use every part of the router', async () => {
    const { dir } = project({
      'src/main.ts': "import { mount } from 'thane';\nimport { AppRoutes } from 'some-package';\nmount(AppRoutes);\n",
    });
    expect(await routeTablesOf([join(dir, 'src', 'main.ts')], dir)).toMatchObject({
      tables: [],
      usesHead: true,
      usesGuards: true,
      usesSearch: true,
      usesLoading: true,
      usesLoadingBar: true,
    });
  });
});

describe('whether an app needs typed search values', () => {
  const search = async (routes: string) => {
    const { dir } = project({
      'src/main.ts': "import Routes from './routes.js';\nconsole.log(Routes);\n",
      'src/routes.ts': `import { defineRoutes, searchNumber } from 'thane/router';\nexport default defineRoutes({ ${routes} });\n`,
    });
    return (await routeTablesOf([join(dir, 'src', 'main.ts')], dir)).usesSearch;
  };

  test('a route with a search schema: yes; none, or only guards: no; a route it cannot read: yes', async () => {
    expect(await search(`'/': { ${PAGE}, search: { page: searchNumber(1) } }, notFound: { ${PAGE} }`)).toBe(true);
    expect(await search(`'/': { ${PAGE}, canEnter: () => true }, notFound: { ${PAGE} }`)).toBe(false);
    expect(await search(`'/': { ${PAGE} }, notFound: { ${PAGE} }`)).toBe(false);
    expect(await search(`'/': { ...{ ${PAGE} } }, notFound: { ${PAGE} }`)).toBe(false);
    expect(await search(`'/': { ...page() }, notFound: { ${PAGE} }`)).toBe(true);
  });
});

describe('what an app shows while a page is on its way', () => {
  const DATA =
    "import { definePage } from 'thane';\nexport const Home = definePage('/', async () => 1, ({ data }) => ({}));\n";
  const PLAIN = "import { definePage } from 'thane';\nexport const Home = definePage('/', () => ({}));\n";
  const loading = async (entry: string, before = '', page = DATA) => {
    const { dir } = project({
      'src/main.ts': "import Routes from './routes.js';\nconsole.log(Routes);\n",
      'src/page.ts': page,
      'src/routes.ts': `import { defineRoutes } from 'thane/router';\n${before}\nexport default defineRoutes({ '/': { ${PAGE} }, notFound: { ${PAGE} }${entry} });\n`,
    });
    const { tables, usesLoading, usesLoadingBar } = await routeTablesOf([join(dir, 'src', 'main.ts')], dir);
    // It is no route: a build writes no page for it, and its name is no path
    expect(tables[0]!.routes.map(({ path }) => path)).toEqual(['/']);
    return { usesLoading, usesLoadingBar };
  };

  const all = { usesLoading: true, usesLoadingBar: true };
  const none = { usesLoading: false, usesLoadingBar: false };

  test("the router's bar, without an entry and with one that says how it looks", async () => {
    for (const entry of ['', ", loading: { color: 'red' }", ', loading: {}']) expect(await loading(entry)).toEqual(all);
  });

  test('nothing without an entry in an app where no page loads its data; what the table asks for is there', async () => {
    expect(await loading('', '', PLAIN)).toEqual(none);
    for (const entry of [", loading: { color: 'red' }", ', loading: {}'])
      expect(await loading(entry, '', PLAIN)).toEqual(all);
    expect(await loading(', loading: { component: Loading }', '', PLAIN)).toEqual({ ...all, usesLoadingBar: false });
    // A table with routes the build cannot read may have its `loading` among them
    expect(await loading(', ...rest()', '', PLAIN)).toEqual(all);
  });

  test('a page of its own: no bar; false: nothing at all', async () => {
    expect(await loading(', loading: { component: Loading }')).toEqual({ usesLoading: true, usesLoadingBar: false });
    expect(await loading(', loading: false')).toEqual({ usesLoading: false, usesLoadingBar: false });
  });

  test('what it says is read where it is written, and what the compiler cannot read may be the bar', async () => {
    expect(await loading(', loading: given', 'const given = false;')).toEqual(none);
    expect(await loading(', loading', 'const loading = false;')).toEqual(none);
    expect(await loading(', loading: false, ...rest', 'const rest = {};')).toEqual(none);
    expect(await loading(', loading: false, ...rest', 'const rest = { loading: {} };')).toEqual(all);
    expect(await loading(', loading: given', 'let given = false;')).toEqual(all);
    expect(await loading(', loading', 'let loading = false;')).toEqual(all);
  });
});

describe('whether an app needs the link handling', () => {
  test('a plain link to a path or an expression counts; one with its own click handler, or to elsewhere, does not', () => {
    const cases: Array<[string, boolean]> = [
      ['<a href="/about">x</a>', true],
      ["<a class='x' href='/about'>", true],
      ['<a href=${href("/u/:id", { id })}>', true],
      ['<a href="./x">', true],
      ['<a href="../x">', true],
      ['<a href="/about" @click.prevent=${go}>', false],
      ['<a href="https://x.test">', false],
      ['<a href="//cdn.test/x">', false],
      ['<a href="mailto:a@b.c">', false],
      ['<a href="#top">', false],
      ['<abbr href="/x">', false],
      ['<area href="/x">', false],
    ];
    for (const [markup, expected] of cases) {
      const source = parse('page.ts', `export const view = html\`${markup}\`;`);
      expect({ markup, plain: hasPlainLink(source) }).toEqual({ markup, plain: expected });
    }
  });

  test('a `>` in an expression of the tag ends nothing, and a link in a comment is none', () => {
    const plain = (source: string) => hasPlainLink(parse('page.ts', source));
    expect(plain("const v = html`<a class=${n() > 2 ? 'a' : 'b'} href=\"/about\">x</a>`;")).toBe(true);
    expect(plain('const v = html`<a title="a > b" href="/about">x</a>`;')).toBe(true);
    expect(plain('const v = html `<a href=${at("/about")}>x</a>`;')).toBe(true);
    expect(plain('const v = html`<!-- <a href="/about">x</a> --><p>x</p>`;')).toBe(false);
    expect(plain('// <a href="/about">\nexport {};')).toBe(false);
    // A template in a template, and markup in a text that the page may be given
    expect(plain('const v = html`<p>${when(on(), html`<a href="/about">x</a>`)}</p>`;')).toBe(true);
    expect(plain('box.innerHTML = \'<a href="/about">x</a>\';')).toBe(true);
  });

  test("a plain link in a module the entry reaches, or in index.html, turns it on; another app's does not", async () => {
    const links = async (files: Record<string, string>, html?: string) => {
      const { dir } = project({ 'src/main.ts': "import './page.js';\n", 'src/page.ts': 'export {};\n', ...files });
      if (html !== undefined) writeFileSync(join(dir, 'index.html'), html);
      return (
        await routeTablesOf(
          [join(dir, 'src', 'main.ts')],
          dir,
          html === undefined ? undefined : join(dir, 'index.html'),
        )
      ).usesLinks;
    };
    expect(await links({})).toBe(false);
    expect(await links({ 'src/page.ts': 'export const t = html`<a href="/about">About</a>`;\n' })).toBe(true);
    expect(await links({ 'src/other.ts': 'export const t = html`<a href="/about">About</a>`;\n' })).toBe(false);
    expect(await links({}, '<body><nav><a href="/about">About</a></nav></body>')).toBe(true);
  });
});

describe('whether an app needs the wait for a route transition', () => {
  const transitions = async (files: Record<string, string>) => {
    const { dir } = project({ 'src/main.ts': "import './app.js';\n", 'src/app.ts': 'export {};\n', ...files });
    return (await routeTablesOf([join(dir, 'src', 'main.ts')], dir)).usesTransitions;
  };

  test("a module the entry reaches imports viewTransition from thane/router: yes; another app's module, or another viewTransition: no", async () => {
    expect(await transitions({})).toBe(false);
    expect(
      await transitions({
        'src/app.ts': "import { viewTransition } from 'thane/router';\nexport const transition = viewTransition;\n",
      }),
    ).toBe(true);
    expect(
      await transitions({
        'src/other.ts': "import { viewTransition } from 'thane/router';\nexport const transition = viewTransition;\n",
      }),
    ).toBe(false);
    expect(
      await transitions({
        'src/app.ts': "import { viewTransition } from './mine.js';\nexport const transition = viewTransition;\n",
        'src/mine.ts': 'export const viewTransition = 1;\n',
      }),
    ).toBe(false);
  });
});

const INDEX = [
  '<!doctype html><html><head>',
  '<meta charset="utf-8">',
  '<title>Old</title>',
  '<meta name="description" content="old description">',
  '<meta property="og:title" content=\'old\'>',
  '<link rel="icon" href="/favicon.ico">',
  '<script type="application/ld+json">{"old":true}</script>',
  '<script type="module" src="/main.js"></script>',
  '</head><body></body></html>',
].join('');

describe('withHead', () => {
  test('the title and every tag with the same key are replaced; other tags stay', () => {
    const html = withHead(INDEX, {
      title: 'New & improved',
      tags: [
        { meta: { name: 'description', content: 'new' } },
        { meta: { property: 'og:title', content: 'New' } },
        { script: { type: 'application/ld+json', text: '{"new":true}' } },
      ],
    });
    expect(html).toBe(
      [
        '<!doctype html><html><head>',
        '<meta charset="utf-8">',
        '<link rel="icon" href="/favicon.ico">',
        '<script type="module" src="/main.js"></script>',
        '<title>New &amp; improved</title>',
        '<meta name="description" content="new">',
        '<meta property="og:title" content="New">',
        '<script type="application/ld+json">{"new":true}</script>',
        '</head><body></body></html>',
      ].join(''),
    );
  });

  test('a head without a title keeps the one index.html has', () => {
    expect(withHead(INDEX, { title: undefined, tags: [] })).toBe(INDEX);
  });
});

describe('routePages', () => {
  test('every route without parameters, `/` as the root index.html, with its head', async () => {
    const table = await read(
      [
        "import { defineRoutes, metaName } from 'thane/router';",
        'export default defineRoutes(',
        '  {',
        `    '/': { ${PAGE}, meta: { description: 'Home page' } },`,
        `    '/about/team': { ${PAGE}, meta: { title: 'Team', author: 'Ada' } },`,
        `    '/users/:id': { ${PAGE}, meta: { title: 'User' } },`,
        `    notFound: { ${PAGE}, meta: { title: 'Missing' } },`,
        '  },',
        "  { meta: { siteUrl: 'https://example.com', title: 'Example', titleTemplate: '%s | Example' }, customMeta: { author: metaName('author') } },",
        ');',
      ].join('\n'),
    );
    const pages = routePages('<html><head><title>Old</title></head><body></body></html>', table);
    expect(pages.map((page) => page.file)).toEqual(['index.html', 'about/team/index.html']);
    expect(pages[0]!.html).toContain('<title>Example</title><meta name="description" content="Home page">');
    expect(pages[0]!.html).toContain('<link rel="canonical" href="https://example.com/">');
    expect(pages[1]!.html).toContain('<title>Team | Example</title>');
    expect(pages[1]!.html).toContain('<meta property="og:url" content="https://example.com/about/team">');
    expect(pages[1]!.html).toContain('<meta name="author" content="Ada">');
  });

  test('a route that no folder can be named after gets no page, and nothing is written outside the output', async () => {
    const table = await read(
      [
        "import { defineRoutes } from 'thane/router';",
        'export default defineRoutes({',
        `  '/': { ${PAGE} },`,
        `  '/../outside': { ${PAGE} },`,
        `  '/a/./b': { ${PAGE} },`,
        `  '/files/*': { ${PAGE} },`,
        `  '/what?': { ${PAGE} },`,
        `  '/über/uns': { ${PAGE} },`,
        `  notFound: { ${PAGE} },`,
        '});',
      ].join('\n'),
    );
    expect(routePages('<html><head></head><body></body></html>', table).map((page) => page.file)).toEqual([
      'index.html',
      'über/uns/index.html',
    ]);
  });
});
