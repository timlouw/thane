/**
 * Watch mode (`thane dev`) finds a component file added after the build started: each rebuild scans
 * again, so a child component call to the new component is compiled as one.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from '../../typescript.js';
import { createBundler } from '../../bundler.js';
import { createBuildContext } from '../../utils/file-utils.js';
import { ComponentPrecompilerPlugin } from './component-precompiler.js';

let root = '';
const originalCwd = process.cwd();

beforeAll(() => {
  // Windows holds the folder a process was started in, and the compiler is one: it starts here, not in a folder of a test
  parse('start.ts', '');
  root = realpathSync(mkdtempSync(join(tmpdir(), 'thane-watch-rescan-')));
  mkdirSync(join(root, 'src'));
});

afterAll(() => {
  process.chdir(originalCwd);
  rmSync(root, { recursive: true, force: true });
});

const app = (body: string, imports = ''): string =>
  `import { defineComponent, html, mount } from 'thane';\n${imports}\nexport const App = defineComponent(() => ({ template: html\`<div>${body}</div>\` }));\nmount(App);\n`;

test('a rebuild compiles a call to a component whose file was added after the first build', async () => {
  writeFileSync(join(root, 'src', 'main.ts'), app('<p>no card yet</p>'));
  process.chdir(root);
  try {
    const buildContext = await createBuildContext(root);
    const ctx = createBundler({
      entryPoints: [join(root, 'src', 'main.ts')],
      plugins: [
        ComponentPrecompilerPlugin(buildContext),
        {
          name: 'thane-outside',
          setup: (build) => build.onResolve({ filter: /^thane/ }, ({ path }) => ({ path, external: true })),
        },
      ],
    });
    try {
      const first = await ctx.rebuild();
      expect(first.outputFiles[0]!.text).toContain('no card yet');

      writeFileSync(
        join(root, 'src', 'card.ts'),
        "import { defineComponent, html } from 'thane';\nexport const XCard = defineComponent(() => ({ template: html`<p>card</p>` }));\n",
      );
      writeFileSync(join(root, 'src', 'main.ts'), app('${XCard({})}', "import { XCard } from './card.js';"));
      const second = (await ctx.rebuild()).outputFiles[0]!.text;

      expect(second).toContain('<x-card></x-card>');
      expect(second).toContain('XCard.__f(');
      expect(buildContext.components.some(({ selector }) => selector === 'x-card')).toBe(true);
    } finally {
      await ctx.dispose();
    }
  } finally {
    process.chdir(originalCwd);
  }
});
