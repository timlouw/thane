/**
 * The rules about a template itself read every file that holds one, and the rule about how thane is imported
 * every file that imports it: a module of fragments, or of helpers that return a template, has no component, and
 * what it writes is read as a component's is. Each case is a build of an app whose `parts.ts` holds the mistake,
 * and that names what the file exports outside a template: a use of a template that is none has an error of its own.
 */
import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { buildAndReadJs } from '../../testing/build-project.js';
import { findExportedFragments } from '../../utils/ast-utils.js';

/** The app: a component that uses what `parts.ts` exports */
const main = (name: string): string => `import { defineComponent, html, mount } from 'thane';
import { ${name} } from './parts.js';
export const App = defineComponent(() => html\`<main>\${${name}}</main>\`);
mount(App);
`;

/** An app that imports the file, and shows nothing of it */
const beside = (name: string): string => `import { defineComponent, html, mount } from 'thane';
import { ${name} } from './parts.js';
export const App = defineComponent(() => html\`<main></main>\`);
console.log(${name});
mount(App);
`;

const build = (name: string, parts: string, app = beside(name)): Promise<string> =>
  buildAndReadJs(app, { extraFiles: { 'src/parts.ts': parts }, config: { strictTypeCheck: false } });

describe('The template rules, in a module without a component', () => {
  test('THANE403: a template declared with let', async () => {
    const parts = "import { html } from 'thane';\nlet inner = html`<p>hi</p>`;\nexport const banner = () => inner;\n";
    await expect(build('banner', parts)).rejects.toThrow('THANE403: `inner` holds an `html` template');
  });

  test('THANE403: a fragment exported with let is no fragment, and its module is read', async () => {
    const parts = "import { html } from 'thane';\nexport let banner = html`<p>hi</p>`;\n";
    const file = ts.createSourceFile('parts.ts', parts, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    expect(findExportedFragments(file)).toEqual([]);
    await expect(build('banner', parts)).rejects.toThrow('THANE403: `banner` holds an `html` template');
  });

  test('THANE404: a template as a value in a tag', async () => {
    const parts =
      "import { html, signal } from 'thane';\nconst on = signal(true);\n" +
      "export const card = () => html`<p title=${on() ? html`<b>a</b>` : ''}>x</p>`;\n";
    await expect(build('card', parts)).rejects.toThrow('THANE404');
  });

  test('THANE414: a signal without its call', async () => {
    const parts =
      "import { html, signal } from 'thane';\nconst total = signal(0);\nexport const count = html`<p>${total}</p>`;\n";
    await expect(build('count', parts)).rejects.toThrow('THANE414: `${total}` is the signal `total` itself');
  });

  test('THANE413: html imported under another name, in a file that never writes `html`', async () => {
    const parts = "import { html as h } from 'thane';\nexport const banner = h`<p>hi</p>`;\n";
    await expect(build('banner', parts)).rejects.toThrow('THANE413');
  });

  test('THANE413: defineRoutes imported under another name, in a file that imports the router alone', async () => {
    const parts =
      "import { defineRoutes as routes } from 'thane/router';\n" +
      "export const banner = () => String(routes({ notFound: { redirectTo: '/' } } as never));\n";
    await expect(build('banner', parts)).rejects.toThrow('THANE413: `defineRoutes` is imported as `routes`');
  });

  test('a module of fragments that is written as a component would write it builds', async () => {
    const parts =
      "import { html, signal } from 'thane';\nconst total = signal(0);\n" +
      'export const banner = html`<p>hi</p>`;\nexport const count = html`<p>${total()}</p>`;\n';
    const js = await build('count', parts, main('count'));
    expect(js).toContain('total.subscribe(');
  });
});
