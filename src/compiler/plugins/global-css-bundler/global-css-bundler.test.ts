/**
 * What the build makes of a stylesheet file, and of one it cannot read.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OnLoadArgs, OnLoadResult, PluginBuild } from '../../bundler.js';
import { GlobalCSSBundlerPlugin } from './global-css-bundler.js';

let root = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'thane-css-'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The plugin's loader for `.css` files */
const loader = (): ((args: Pick<OnLoadArgs, 'path'>) => Promise<OnLoadResult>) => {
  let load: ((args: Pick<OnLoadArgs, 'path'>) => Promise<OnLoadResult>) | undefined;
  void GlobalCSSBundlerPlugin().setup({
    onLoad: (_options: unknown, callback: typeof load) => (load = callback),
  } as unknown as PluginBuild);
  return load!;
};

test('a stylesheet becomes a module whose default export is its text', async () => {
  const file = join(root, 'app.css');
  writeFileSync(file, '/* a comment */\n.card { color: red; }\n');
  const result = await loader()({ path: file });
  expect(result.errors).toBeUndefined();
  expect(result.contents).toContain('export default ');
  expect(result.contents).toContain('.card { color: red; }');
});

test('a stylesheet that cannot be read is an error of the build, and not an empty stylesheet', async () => {
  // A folder named like a stylesheet: reading it fails, as a file does that is locked or was removed meanwhile
  const file = join(root, 'folder.css');
  mkdirSync(file);
  const result = await loader()({ path: file });
  expect(result.contents).toBeUndefined();
  expect(result.errors).toHaveLength(1);
  expect(result.errors![0]!.text).toContain(`The stylesheet ${file} could not be read: `);
});
