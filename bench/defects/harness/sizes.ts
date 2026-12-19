/**
 * The size of an app as it would ship: the JavaScript of a minified production build, as written, and compressed
 * with gzip and with Brotli.
 *
 * Two kinds of app are measured:
 *   a counter         one button that counts its clicks: the least a framework ships. In each arm, and in Svelte,
 *                     which is no arm and is built here by the same Vite with the same settings
 *   a reference app   of each spec, in each arm: the app, what it uses of its framework, and the fake backend's
 *                     client (`src/api.js` and `src/flights.js`, the same in every arm)
 *
 * The three arms Vite builds are scored without its minifier; `build()` is asked for it here, for the one question
 * of how much a browser downloads. Thane's and Angular's production builds are minified as they are scored. The
 * counter uses no backend, but ReactiveScript's entry hands the client to the app, so that arm's counter carries it.
 *
 * Usage: bun bench/defects/harness/sizes.ts
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { ARMS, type Arm, FACTS, SPECS, SVELTE, type Spec } from './arms.ts';
import { build } from './build.ts';
import { removeRun, scaffold } from './scaffold.ts';

const COUNTER: Record<Arm, string> = {
  react:
    "import { useState } from 'react';\n\n" +
    'export default function App() {\n' +
    '  const [count, setCount] = useState(0);\n' +
    '  return <button onClick={() => setCount(count + 1)}>clicked {count}</button>;\n' +
    '}\n',
  solid:
    "import { createSignal } from 'solid-js';\n\n" +
    'export default function App() {\n' +
    '  const [count, setCount] = createSignal(0);\n' +
    '  return <button onClick={() => setCount((now) => now + 1)}>clicked {count()}</button>;\n' +
    '}\n',
  rx:
    'export default component App() {\n' +
    '  source count := 0\n' +
    '  <button onClick={() => { count := n => n + 1 }}>clicked {count}</button>\n' +
    '}\n',
  thane:
    "import { defineComponent, html, signal } from 'thane';\n\n" +
    'export const App = defineComponent(() => {\n' +
    '  const count = signal(0);\n' +
    '  return html`<button @click=${count(count() + 1)}>clicked ${count()}</button>`;\n' +
    '});\n',
  angular:
    "import { Component, signal } from '@angular/core';\n\n" +
    '@Component({\n' +
    "  selector: 'app-root',\n" +
    '  template: `<button (click)="count.set(count() + 1)">clicked {{ count() }}</button>`,\n' +
    '})\n' +
    'export class App {\n' +
    '  protected readonly count = signal(0);\n' +
    '}\n',
};

const SVELTE_COUNTER =
  '<script>\n  let count = $state(0);\n</script>\n\n<button onclick={() => count++}>clicked {count}</button>\n';

interface Size {
  raw: number;
  gzip: number;
  brotli: number;
}

const scripts = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return scripts(path);
    return name.endsWith('.js') ? [path] : [];
  });

const sizeOf = (dist: string): Size => {
  const size = { raw: 0, gzip: 0, brotli: 0 };
  for (const file of scripts(dist)) {
    const bytes = readFileSync(file);
    size.raw += bytes.length;
    size.gzip += gzipSync(bytes, { level: 9 }).length;
    size.brotli += brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
  }
  return size;
};

const work = mkdtempSync(join(tmpdir(), 'defects-sizes-'));

/** The size of one app in one arm: a spec's reference, or the counter in a run directory of the first spec */
const measure = async (app: Spec | 'counter', arm: Arm): Promise<Size> => {
  const dir =
    app === 'counter'
      ? scaffold(SPECS[0], arm, join(work, `counter-${arm}`))
      : scaffold(app, arm, join(work, `${app}-${arm}`), 'reference');
  try {
    if (app === 'counter') {
      const entry = join(dir, FACTS[arm].entry);
      mkdirSync(dirname(entry), { recursive: true });
      writeFileSync(entry, COUNTER[arm]);
    }
    const built = await build(dir, { minify: true });
    if (!built.ok) throw new Error(`${app} in ${arm} did not build (${built.stage}):\n${built.output}`);
    return sizeOf(built.dist);
  } finally {
    removeRun(dir);
  }
};

/** Svelte's counter, built as `build()` builds an arm for this table: Vite, minified, no module-preload polyfill */
const measureSvelte = async (): Promise<Size> => {
  if (!existsSync(join(SVELTE, 'node_modules'))) {
    throw new Error("Svelte's packages are not installed: run bun bench/defects/harness/setup.ts svelte");
  }
  const dir = join(work, 'counter-svelte');
  mkdirSync(dir, { recursive: true });
  symlinkSync(join(SVELTE, 'node_modules'), join(dir, 'node_modules'), 'junction');
  try {
    writeFileSync(join(dir, 'App.svelte'), SVELTE_COUNTER);
    writeFileSync(
      join(dir, 'entry.js'),
      "import { mount } from 'svelte';\nimport App from './App.svelte';\n" +
        "mount(App, { target: document.getElementById('app') });\n",
    );
    writeFileSync(
      join(dir, 'index.html'),
      '<!doctype html><html><head><meta charset="utf-8"><title>app</title></head><body><div id="app"></div>' +
        '<script type="module" src="./entry.js"></script></body></html>\n',
    );
    const from = async (name: string): Promise<Record<string, unknown>> =>
      (await import(pathToFileURL(Bun.resolveSync(name, SVELTE)).href)) as Record<string, unknown>;
    const vite = await from('vite');
    const plugin = await from('@sveltejs/vite-plugin-svelte');
    await (vite['build'] as (config: object) => Promise<unknown>)({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      base: './',
      plugins: [(plugin['svelte'] as (options: object) => unknown)({ configFile: false })],
      build: { outDir: 'dist', emptyOutDir: true, minify: true, modulePreload: { polyfill: false } },
    });
    return sizeOf(join(dir, 'dist'));
  } finally {
    removeRun(dir);
  }
};

const sizes = new Map<string, Size>();
for (const app of ['counter', ...SPECS] as const) {
  for (const arm of ARMS) sizes.set(`${app}/${arm}`, await measure(app, arm));
}
const svelte = await measureSvelte();
rmSync(work, { recursive: true, force: true });

const kb = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KB`;
const MEASURES = [
  ['raw', 'Minified'],
  ['gzip', 'Minified, gzip'],
  ['brotli', 'Minified, Brotli'],
] as const;
const titles = ARMS.map((arm) => FACTS[arm].title);

console.log('\n### A counter\n');
console.log(`| | ${titles.join(' | ')} | Svelte 5 |`);
console.log(`| :--- | ${titles.map(() => '---:').join(' | ')} | ---: |`);
for (const [pick, title] of MEASURES) {
  const cells = ARMS.map((arm) => kb(sizes.get(`counter/${arm}`)![pick]));
  console.log(`| ${title} | ${cells.join(' | ')} | ${kb(svelte[pick])} |`);
}
for (const [pick, title] of MEASURES) {
  console.log(`\n### The reference apps: ${title.toLowerCase()}\n`);
  console.log(`| App | ${titles.join(' | ')} |`);
  console.log(`| :--- | ${titles.map(() => '---:').join(' | ')} |`);
  for (const spec of SPECS) {
    console.log(`| ${spec} | ${ARMS.map((arm) => kb(sizes.get(`${spec}/${arm}`)![pick])).join(' | ')} |`);
  }
}
