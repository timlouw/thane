/**
 * A page is typed from its own route pattern: `definePage('/users/:id', ({ route }) => …)` gives
 * `route.params.id`, and the route table takes the page at that pattern only.
 *
 * One program holds the runtime, the route types a build generates for four routes, and a usage file with one
 * case per form; a case's diagnostics are the ones on its lines.
 */
import { describe, expect, test } from 'bun:test';
import { typeCases } from '../compiler/testing/type-cases.js';

const VALID: Record<string, string> = {
  'a parameter, from the pattern':
    "definePage('/users/:id', ({ route }) => {\n    const id: string = route.params.id;\n    return html`${id}`;\n  });",
  'two parameters':
    "definePage('/users/:id/posts/:post', ({ route }) => html`${route.params.id} ${route.params.post}`);",
  'the pattern and the path, as literals':
    "definePage('/about', ({ route }) => {\n    const pattern: '/about' = route.pattern;\n    const path: string = route.path;\n    return html`${pattern} ${path}`;\n  });",
  "the path of a route with parameters, and the route's other fields":
    "definePage('/users/:id', ({ route, root }) => {\n    const path: string = route.path;\n    const host: HTMLElement = root;\n    return html`${path} ${route.hash} ${route.title} ${route.searchParams.get('q')} ${host.id}`;\n  });",
  "search values, from the route's schema":
    "definePage('/users/:id', ({ route }) => {\n    const tab: string = route.search.tab;\n    const page: number = route.search.page;\n    return html`${tab} ${page}`;\n  });",
  'what failed, on the page of the error route':
    "definePage('error', ({ route }) => {\n    const failure: unknown = route.error;\n    const pattern: 'error' = route.pattern;\n    return html`${String(failure)} ${pattern}`;\n  });",
  'the route that is on its way, on the loading page':
    "definePage('loading', ({ route }) => {\n    const pattern: '/' | '/about' | '/users/:id' | '/users/:id/posts/:post' | 'notFound' | 'error' = route.pattern;\n    const id: string | undefined = route.params['id'];\n    const title: string = route.title;\n    return html`${pattern} ${id ?? ''} ${title} ${route.path}`;\n  });",
  'a loading page of the app’s own, with its delay':
    "defineRoutes({ '/': { component: plain }, notFound: { component: plain }, loading: { component: loadingPage, delay: 0 } });\n  defineRoutes({ '/': { component: plain }, notFound: { component: plain }, loading: { component: plain } });",
  "the router's bar as the app wants it, and none":
    "defineRoutes({ notFound: { component: plain }, loading: { color: 'var(--brand)', height: '6px', label: 'Laai', delay: 0 } });\n  defineRoutes({ notFound: { component: plain }, loading: false });",
  'the path, on the page of the notFound route': "definePage('notFound', ({ route }) => html`${route.path}`);",
  'the data a load returned, without what it returns for a page that is not there':
    "definePage(\n    '/users/:id',\n    async ({ params }, signal) => {\n      const id: string = params.id;\n      const aborts: AbortSignal = signal;\n      return id && !aborts.aborted ? { name: id } : null;\n    },\n    ({ route, data }) => {\n      const name: string = data.name;\n      return html`${name} ${route.params.id}`;\n    },\n  );",
  'a load by its name, and the same page in a route table':
    "const load = (route: { params: { id: string } }) => [route.params.id];\n  const loaded = definePage('/users/:id', load, ({ data }) => html`${data.length}`);\n  defineRoutes({ '/users/:id': { component: loaded }, notFound: { component: plain } });",
  'a setup that returns its template, styles and hooks':
    "definePage('/about', () => ({ template: html`<p>About</p>`, styles: '', onMount: () => {}, onDestroy: () => {} }));",
  'a route table with each page at its pattern, given and loaded by name':
    "defineRoutes({\n    '/': { component: plain },\n    '/about': { component: aboutPage },\n    '/users/:id': { component: () => Promise.resolve(userPage) },\n    '/users/:id/posts/:post': { component: () => Promise.resolve({ postPage }).then((m) => m.postPage) },\n    notFound: { component: missingPage },\n    error: { component: () => Promise.resolve(errorPage) },\n  });",
  'a component that is no page, at any route, given or loaded':
    "defineRoutes({\n    '/': { component: plain },\n    '/about': { component: () => Promise.resolve(plain) },\n    notFound: { component: plain },\n  });",
  "the router's options, on a shell with routes and on the routes alone":
    "const routes = defineRoutes({ notFound: { component: plain } });\n  mount(plain, { routes, transition: viewTransition, scrollRestoration: false });\n  mount(routes, { transition: viewTransition, scrollRestoration: { behavior: 'smooth' } });",
  'a component alone, with a target and props': 'mount(plain, { target: document.body, props: {} });\n  mount(plain);',
  'a component whose props are all optional, as a route’s component':
    "const card = defineComponent<{ label?: string }>(({ props }) => html`${props.label ?? ''}`);\n  defineRoutes({ '/about': { component: card }, notFound: { component: () => Promise.resolve(card) } });",
  'a loader whose module is not typed':
    "defineRoutes({ '/': { component: untyped }, notFound: { component: plain } });",
};
const INVALID: Record<string, [string, RegExp]> = {
  'a misspelled parameter': [
    "definePage('/users/:id', ({ route }) => html`${route.params.idd}`);",
    /Property 'idd' does not exist/,
  ],
  'a parameter of a route without parameters': [
    "definePage('/about', ({ route }) => html`${route.params.id}`);",
    /Property 'id' does not exist/,
  ],
  'a field the loaded data does not have': [
    "definePage('/users/:id', async () => ({ name: '' }), ({ data }) => html`${data.nam}`);",
    /Property 'nam' does not exist/,
  ],
  'data, on a page that loads none': [
    "definePage('/users/:id', ({ data }) => html`${data}`);",
    /Property 'data' does not exist/,
  ],
  'what a load that returns nothing gave': [
    "definePage('/about', async () => {}, ({ data }) => html`${data.name}`);",
    /Property 'name' does not exist/,
  ],
  'a parameter of another route, in a load': [
    "definePage('/about', async ({ params }) => params.id, ({ data }) => html`${data}`);",
    /Property 'id' does not exist/,
  ],
  'a pattern that is no route': [
    "definePage('/usres/:id', () => html`<p></p>`);",
    /'"\/usres\/:id"' is not assignable to parameter of type/,
  ],
  'a search value the schema does not declare': [
    "definePage('/users/:id', ({ route }) => html`${route.search.tabb}`);",
    /Property 'tabb' does not exist/,
  ],
  'the error, on a page of another route': [
    "definePage('/about', ({ route }) => html`${String(route.error)}`);",
    /Property 'error' does not exist/,
  ],
  'the page of a route as the loading page': [
    "defineRoutes({ '/about': { component: aboutPage }, notFound: { component: plain }, loading: { component: aboutPage } });",
    /This page is the page of '\/about', and this route is 'loading'/,
  ],
  'a loading page that has to be loaded itself': [
    'defineRoutes({ notFound: { component: plain }, loading: { component: () => Promise.resolve(loadingPage) } });',
    /is not assignable to type/,
  ],
  'a loading page that loads data': [
    "definePage('loading', async () => ({ name: '' }), ({ data }) => html`${data.name}`);",
    /'"loading"' is not assignable to parameter of type/,
  ],
  'a loading page that needs props': [
    'const card = defineComponent<{ id: string }>(({ props }) => html`${props.id}`);\n  defineRoutes({ notFound: { component: plain }, loading: { component: card } });',
    /The router gives a page no props, and this component needs some/,
  ],
  'an option of the bar beside a loading page': [
    "defineRoutes({ notFound: { component: plain }, loading: { component: loadingPage, color: 'red' } });",
    /is not assignable to type/,
  ],
  'a route whose key is no path': [
    'defineRoutes({ about: { component: plain }, notFound: { component: plain } });',
    /A route's key is its path, '\/about', or one of 'notFound', 'error' and 'loading'/,
  ],
  'props, on a page': [
    "definePage('/about', ({ props }) => html`${String(props)}`);",
    /Property 'props' does not exist/,
  ],
  'a route, in a component': [
    'defineComponent(({ route }) => html`${String(route)}`);',
    /Property 'route' does not exist on type 'ComponentContext<{}>'/,
  ],
  'a page at another route': [
    "defineRoutes({ '/about': { component: userPage }, notFound: { component: plain } });",
    /This page is the page of '\/users\/:id', and this route is '\/about': a page is mounted at its own pattern\./,
  ],
  'a page at a route with the same parameters': [
    "defineRoutes({ '/users/:id/posts/:post': { component: postPage }, '/users/:id': { component: postPage }, notFound: { component: plain } });",
    /This page is the page of '\/users\/:id\/posts\/:post', and this route is '\/users\/:id'/,
  ],
  'a loaded page at another route': [
    "defineRoutes({ '/about': { component: () => Promise.resolve(userPage) }, notFound: { component: plain } });",
    /This page is the page of '\/users\/:id', and this route is '\/about': a page is mounted at its own pattern\./,
  ],
  'a loader that gives a module with a default export, and not the page': [
    "defineRoutes({ '/about': { component: () => Promise.resolve({ default: aboutPage }) }, notFound: { component: plain } });",
    /A lazy page is picked from its module by name: \(\) => import\('\.\/home\.page\.js'\)\.then\(\(m\) => m\.HomePage\)/,
  ],
  'a loader that gives a module of named exports': [
    "defineRoutes({ '/about': { component: () => Promise.resolve({ aboutPage }) }, notFound: { component: plain } });",
    /A lazy page is picked from its module by name/,
  ],
  'a page of a route as the notFound page': [
    "defineRoutes({ '/about': { component: aboutPage }, notFound: { component: aboutPage } });",
    /This page is the page of '\/about', and this route is 'notFound'/,
  ],
  'a component that needs props, as a route’s component': [
    "const card = defineComponent<{ id: string }>(({ props }) => html`${props.id}`);\n  defineRoutes({ '/users/:id': { component: card }, notFound: { component: plain } });",
    /The router gives a page no props, and this component needs some: read the route with definePage\('\/users\/:id'/,
  ],
  'a loaded component that needs props, as a route’s component': [
    "const card = defineComponent<{ id: string }>(({ props }) => html`${props.id}`);\n  defineRoutes({ '/users/:id': { component: () => Promise.resolve(card) }, notFound: { component: plain } });",
    /The router gives a page no props, and this component needs some/,
  ],
  'a page called in a template': ['const shown = html`${userPage()}`;\n  void shown;', /not callable/],
  'a page given to mount()': ['mount(userPage);', /is not assignable to parameter of type/],
  'a transition on a mount without routes': [
    'mount(plain, { transition: viewTransition });',
    /Property 'routes' is missing/,
  ],
  'scroll restoration on a mount without routes': [
    'mount(plain, { scrollRestoration: false });',
    /Property 'routes' is missing/,
  ],
};

const dir = import.meta.dir.replaceAll('\\', '/');
// As the build writes it (compiler/plugins/router-typegen)
const register = [
  'declare global {',
  '  namespace ThaneTypeRegistry {',
  '    interface RouteTables {',
  "      'src/routes.ts': {",
  "        routePaths: '/' | '/about' | '/users/:id' | '/users/:id/posts/:post';",
  '        search: {',
  "          '/users/:id': { 'tab': string; 'page': number; };",
  '        };',
  '      };',
  '    }',
  '  }',
  '}',
  'export {};',
].join('\n');
const cases = Object.entries({ ...VALID, ...Object.fromEntries(Object.entries(INVALID).map(([k, [c]]) => [k, c])) });
const setup = [
  `import { defineComponent, definePage, html, mount } from '${dir}/index.js';`,
  `import { defineRoutes, viewTransition } from '${dir}/router-exports.js';`,
  'const plain = defineComponent(() => html`<p></p>`);',
  "const aboutPage = definePage('/about', () => html`<p></p>`);",
  "const userPage = definePage('/users/:id', ({ route }) => html`${route.params.id}`);",
  "const postPage = definePage('/users/:id/posts/:post', ({ route }) => html`${route.params.post}`);",
  "const missingPage = definePage('notFound', ({ route }) => html`${route.path}`);",
  "const errorPage = definePage('error', ({ route }) => html`${String(route.error)}`);",
  "const loadingPage = definePage('loading', ({ route }) => html`${route.title}`);",
  'declare const untyped: () => Promise<any>;',
  'void mount;',
];

const errorsOf = typeCases(setup, cases, register);

describe('a page, typed from its route pattern', () => {
  test('a page reads its route, and the route table takes it at its pattern', () => {
    expect(errorsOf('setup')).toEqual([]);
    for (const name of Object.keys(VALID)) expect({ [name]: errorsOf(name) }).toEqual({ [name]: [] });
  }, 60_000);

  for (const [name, [, message]] of Object.entries(INVALID)) {
    test(`${name} is a type error`, () => {
      expect(
        errorsOf(name)
          .map(({ says }) => says)
          .join('\n'),
      ).toMatch(message);
    });
  }
});
