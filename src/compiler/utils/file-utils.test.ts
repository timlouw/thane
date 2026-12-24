/**
 * Characterisation of createBuildContext: it scans the working directory and the project root, skips the
 * excluded folders, those whose name starts with a dot and .d.ts files, and indexes every defineComponent, exported
 * or not, by name and by selector.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { parse } from '../typescript.js';
import { createBuildContext, getContentType, projectRootWarning, refreshBuildContext } from './file-utils.js';
import { sourceCache } from './cache.js';

const FILES: Record<string, string> = {
  'src/main.ts': `import { AppShell } from './app-shell';\nconsole.log(AppShell);\n`,
  'src/app-shell.ts': `export const AppShell = defineComponent(() => ({ template: html\`<p>a</p>\` }));\n`,
  'src/widgets/card.ts': [
    `export const Card = defineComponent(() => ({ template: html\`<p>c</p>\` }));`,
    `export const Other = defineComponent(() => ({ template: html\`<p>o</p>\` }));`,
    `const Hidden = defineComponent(() => ({ template: html\`<p>h</p>\` }));`,
    `export const notAComponent = Math.max(1, 2);`,
    '',
  ].join('\n'),
  'src/types.d.ts': `export const Ghost = defineComponent(() => ({ template: html\`\` }));\n`,
  'src/readme.md': 'not scanned\n',
  'node_modules/pkg/index.ts': `export const Nm = defineComponent(() => ({ template: html\`\` }));\n`,
  'dist/out.ts': `export const Dist = defineComponent(() => ({ template: html\`\` }));\n`,
  '.git/hook.ts': `export const Git = defineComponent(() => ({ template: html\`\` }));\n`,
  '.build/out.ts': `export const Built = defineComponent(() => ({ template: html\`\` }));\n`,
  'coverage/c.ts': '',
  'deep/a/b/c/leaf.ts': `export const LeafNode = defineComponent(() => ({ template: html\`\` }));\n`,
};

let root = '';
const originalCwd = process.cwd();

beforeAll(() => {
  // Windows holds the folder a process was started in, and the compiler is one: it starts here, not in a folder of a test
  parse('start.ts', '');
  root = realpathSync(mkdtempSync(join(tmpdir(), 'thane-build-context-')));
  for (const [rel, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
});

afterAll(() => {
  process.chdir(originalCwd);
  rmSync(root, { recursive: true, force: true });
});

test('createBuildContext scans the working directory', async () => {
  process.chdir(root);
  let ctx;
  try {
    ctx = await createBuildContext();
  } finally {
    process.chdir(originalCwd);
  }
  const rel = (p: string) => relative(root, p).replace(/\\/g, '/');
  expect(ctx.tsFiles.map(rel).sort()).toEqual([
    'deep/a/b/c/leaf.ts',
    'src/app-shell.ts',
    'src/main.ts',
    'src/widgets/card.ts',
  ]);
  expect(Object.keys(ctx).sort()).toEqual(['components', 'componentsBySelector', 'projectRoot', 'tsFiles']);
  expect(relative(root, ctx.projectRoot)).toBe('');
  const byName = Object.fromEntries(ctx.components.map((d) => [d.name, [d.selector, rel(d.filePath), d.exported]]));
  const bySelector = Object.fromEntries([...ctx.componentsBySelector].map(([k, d]) => [k, [d.name, rel(d.filePath)]]));
  expect(byName).toEqual({
    AppShell: ['app-shell', 'src/app-shell.ts', true],
    Card: ['card', 'src/widgets/card.ts', true],
    Other: ['other', 'src/widgets/card.ts', true],
    Hidden: ['hidden', 'src/widgets/card.ts', false],
    LeafNode: ['leaf-node', 'deep/a/b/c/leaf.ts', true],
  });
  expect(bySelector).toEqual({
    'app-shell': ['AppShell', 'src/app-shell.ts'],
    'card': ['Card', 'src/widgets/card.ts'],
    'other': ['Other', 'src/widgets/card.ts'],
    'hidden': ['Hidden', 'src/widgets/card.ts'],
    'leaf-node': ['LeafNode', 'deep/a/b/c/leaf.ts'],
  });
});

/** Scanned files relative to `root`, in scan order, for a build started in `cwd`. */
const scanFrom = async (cwd: string, projectRoot?: string): Promise<string[]> => {
  process.chdir(cwd);
  try {
    const ctx = await createBuildContext(projectRoot);
    return ctx.tsFiles.map((p) => relative(root, p).replace(/\\/g, '/'));
  } finally {
    process.chdir(originalCwd);
  }
};

describe('the project root is scanned beside the working directory', () => {
  test('a project root whose name starts with a dot is scanned, and no other folder of such a name', async () => {
    expect(await scanFrom(join(root, 'deep'), join(root, '.build'))).toEqual(['deep/a/b/c/leaf.ts', '.build/out.ts']);
  });

  test('a project root inside the working directory adds nothing', async () => {
    expect(await scanFrom(root, join(root, 'src'))).toEqual(await scanFrom(root));
    expect(await scanFrom(root, root)).toEqual(await scanFrom(root));
  });

  test('a working directory outside the project: its files first, then the project', async () => {
    const files = await scanFrom(join(root, 'deep'), join(root, 'src'));
    expect(files[0]).toBe('deep/a/b/c/leaf.ts');
    expect(files.slice(1).sort()).toEqual(['src/app-shell.ts', 'src/main.ts', 'src/widgets/card.ts']);
  });

  test('a working directory inside the project: each file once', async () => {
    const files = await scanFrom(join(root, 'src', 'widgets'), root);
    expect(files[0]).toBe('src/widgets/card.ts');
    expect(files.slice(1).sort()).toEqual(['deep/a/b/c/leaf.ts', 'src/app-shell.ts', 'src/main.ts']);
  });
});

describe('projectRootWarning', () => {
  const root = join(tmpdir(), 'thane-root-warning', 'repo');

  test('the root above the folder Thane runs in: a warning that names both', () => {
    const cwd = join(root, 'scratch', 'app');
    const warning = projectRootWarning(root, cwd);
    expect(warning).toContain(`${cwd} has no package.json or tsconfig.json, so it builds as part of ${root}`);
  });

  test('the root is the folder, or not above it: no warning', () => {
    expect(projectRootWarning(root, root)).toBeNull();
    expect(projectRootWarning(join(root, 'apps', 'site'), root)).toBeNull();
    expect(projectRootWarning(join(root, 'other'), join(root, 'scratch'))).toBeNull();
  });
});

describe('getContentType', () => {
  test('the files a web app serves get their type, text with its charset', () => {
    expect(getContentType('/main-ABC.js')).toBe('text/javascript; charset=utf-8');
    expect(getContentType('/index.html')).toBe('text/html; charset=utf-8');
    expect(getContentType('/assets/fonts/inter.woff2')).toBe('font/woff2');
    expect(getContentType('/assets/hero.WEBP')).toBe('image/webp');
    expect(getContentType('/manifest.webmanifest')).toBe('application/manifest+json');
    expect(getContentType('/sitemap.xml')).toBe('application/xml');
    expect(getContentType('/lib.wasm')).toBe('application/wasm');
    expect(getContentType('/favicon.ico')).toBe('image/x-icon');
  });

  test('an unknown extension, or none, is application/octet-stream; a dot in a folder name is not an extension', () => {
    expect(getContentType('/data.bin')).toBe('application/octet-stream');
    expect(getContentType('/LICENSE')).toBe('application/octet-stream');
    expect(getContentType('/v1.2/LICENSE')).toBe('application/octet-stream');
  });
});

test('refreshBuildContext finds a component file added since the scan and forgets a removed one, in place', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'thane-rescan-')));
  const component = (name: string) =>
    `export const ${name} = defineComponent(() => ({ template: html\`<p></p>\` }));\n`;
  writeFileSync(join(dir, 'a.ts'), component('Alpha'));
  writeFileSync(join(dir, 'b.ts'), component('Beta'));
  process.chdir(dir);
  try {
    const ctx = await createBuildContext(dir);
    const parsedA = (await sourceCache.get(join(dir, 'a.ts')))!.sourceFile;
    expect(ctx.components.map((d) => d.name).sort()).toEqual(['Alpha', 'Beta']);

    writeFileSync(join(dir, 'c.ts'), component('Gamma'));
    rmSync(join(dir, 'b.ts'));
    await refreshBuildContext(ctx);

    expect(ctx.components.map((d) => d.name).sort()).toEqual(['Alpha', 'Gamma']);
    expect([...ctx.componentsBySelector.keys()].sort()).toEqual(['alpha', 'gamma']);
    expect(ctx.tsFiles.map((f) => relative(dir, f)).sort()).toEqual(['a.ts', 'c.ts']);
    // An unchanged file is not parsed again
    expect((await sourceCache.get(join(dir, 'a.ts')))!.sourceFile).toBe(parsedA);
  } finally {
    process.chdir(originalCwd);
    rmSync(dir, { recursive: true, force: true });
  }
});
