/**
 * The step that parses a route's search values is in a production build only when a route has a `search` schema:
 * an app with a guard and no schema does not hold it.
 */
import { describe, expect, test } from 'bun:test';
import { buildAndReadJs, PROD_BUILD } from '../compiler/testing/build-project.js';

// The loop over a schema's keys, each given what the query string holds for it
const searchStep = /\.get\([\w$]+\)\?\?void 0/;

const app = (route: string, imports = 'defineRoutes') => ({
  main: `import { mount } from 'thane';\nimport routes from './routes.js';\nmount(routes);\n`,
  routes: `import { defineComponent, html } from 'thane';
import { ${imports} } from 'thane/router';
const Home = defineComponent(() => html\`<p>home</p>\`);
const Missing = defineComponent(() => html\`<p>missing</p>\`);
export default defineRoutes({
  '/': { component: Home, ${route} },
  notFound: { component: Missing },
});
`,
});

describe('the search step of the router', () => {
  test('is left out of an app with a guard and no search schema', async () => {
    const { main, routes } = app('canEnter: () => true');
    const js = await buildAndReadJs(main, { extraFiles: { 'src/routes.ts': routes }, config: PROD_BUILD });
    expect(js).toContain('canEnter');
    expect(js).not.toMatch(searchStep);
  });

  test('is in an app whose route has a schema', async () => {
    const { main, routes } = app(
      'canEnter: () => true, search: { page: searchNumber(1) }',
      'defineRoutes, searchNumber',
    );
    const js = await buildAndReadJs(main, { extraFiles: { 'src/routes.ts': routes }, config: PROD_BUILD });
    expect(js).toMatch(searchStep);
  });
});
