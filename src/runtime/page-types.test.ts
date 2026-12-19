/**
 * A page is typed from its own route pattern: `definePage('/users/:id', ({ route }) => …)` gives
 * `route.params.id`, and the route table takes the page at that pattern only.
 *
 * One program holds the runtime, the route types a build generates for four routes, and a usage file with one
 * case per form; a case's diagnostics are the ones on its lines.
 */
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import ts from 'typescript';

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
  'the path, on the page of the notFound route': "definePage('notFound', ({ route }) => html`${route.path}`);",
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
  'a page given to mount()': ['mount(userPage);', /No overload matches this call/],
  'a transition on a mount without routes': [
    'mount(plain, { transition: viewTransition });',
    /This option is the router's: it is read only when `routes` is given too\./,
  ],
  'scroll restoration on a mount without routes': [
    'mount(plain, { scrollRestoration: false });',
    /This option is the router's: it is read only when `routes` is given too\./,
  ],
};

const dir = import.meta.dir.replaceAll('\\', '/');
const REGISTER = '/typed-pages/routes.generated.d.ts';
const USAGE = '/typed-pages/usage.ts';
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
const usage = [
  `import { defineComponent, definePage, html, mount } from '${dir}/index.js';`,
  `import { defineRoutes, viewTransition } from '${dir}/router-exports.js';`,
  'const plain = defineComponent(() => html`<p></p>`);',
  "const aboutPage = definePage('/about', () => html`<p></p>`);",
  "const userPage = definePage('/users/:id', ({ route }) => html`${route.params.id}`);",
  "const postPage = definePage('/users/:id/posts/:post', ({ route }) => html`${route.params.post}`);",
  "const missingPage = definePage('notFound', ({ route }) => html`${route.path}`);",
  "const errorPage = definePage('error', ({ route }) => html`${String(route.error)}`);",
  'declare const untyped: () => Promise<any>;',
  'void mount;',
  ...cases.map(([, code], i) => `export function case${i}() {\n  ${code}\n}`),
].join('\n');

/** The diagnostics of the usage file, by case name. */
const diagnosticsByCase = (): Map<string, string[]> => {
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    types: [],
    skipLibCheck: true,
  };
  const virtual = new Map([
    [REGISTER, register],
    [USAGE, usage],
  ]);
  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile;
  const fileExists = host.fileExists;
  host.getSourceFile = (name, languageVersion, ...rest) =>
    virtual.has(name)
      ? ts.createSourceFile(name, virtual.get(name)!, languageVersion, true)
      : getSourceFile.call(host, name, languageVersion, ...rest);
  host.fileExists = (name) => virtual.has(name) || fileExists.call(host, name);
  const program = ts.createProgram([join(import.meta.dir, 'index.ts'), REGISTER, USAGE], options, host);
  const file = program.getSourceFile(USAGE)!;
  const lines = usage.split('\n');
  const byCase = new Map<string, string[]>(cases.map(([name]) => [name, []]));
  for (const d of ts.getPreEmitDiagnostics(program, file)) {
    const line = file.getLineAndCharacterOfPosition(d.start ?? 0).line;
    const fn = lines.slice(0, line + 1).findLastIndex((l) => l.startsWith('export function case'));
    const name = fn === -1 ? 'setup' : cases[Number(/case(\d+)/.exec(lines[fn]!)![1])]![0];
    byCase.set(name, [...(byCase.get(name) ?? []), ts.flattenDiagnosticMessageText(d.messageText, '\n')]);
  }
  return byCase;
};

let computed: Map<string, string[]> | undefined;
const diagnostics = (): Map<string, string[]> => (computed ??= diagnosticsByCase());

describe('a page, typed from its route pattern', () => {
  test('a page reads its route, and the route table takes it at its pattern', () => {
    expect(diagnostics().get('setup')).toBeUndefined();
    for (const name of Object.keys(VALID)) expect({ [name]: diagnostics().get(name) }).toEqual({ [name]: [] });
  }, 60_000);

  for (const [name, [, message]] of Object.entries(INVALID)) {
    test(`${name} is a type error`, () => {
      expect(diagnostics().get(name)?.join('\n')).toMatch(message);
    });
  }
});
