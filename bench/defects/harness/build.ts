/**
 * Builds one app, a run directory, into `<dir>/.build/dist` for the tests to drive.
 *
 *   react  `src/App.tsx` (default export) mounted with createRoot under StrictMode, built by Vite
 *   solid  `src/App.tsx` (default export) mounted with `render` from @solidjs/web, built by Vite with Solid's plugin
 *   rx     `src/main.rx` mounted with createApp from @reactivescript/runtime, built by Vite with Solid's plugin,
 *          which loads ReactiveScript's compiler for `.rx` on its own
 *   thane  `src/main.ts` (given) mounts `App` of `src/app/app.component.ts`, built by `thane build`
 *   angular  `src/main.ts` (given) bootstraps `App` of `src/app/app.ts`, built by the Angular CLI's `ng build`
 *          with the project's `angular.json`: its `production` or its `development` configuration
 *
 * A development build is what an agent's `./test` runs, so that a framework's own warnings reach the console;
 * a run is scored on the production build. Vite's builds are not minified, so that an error names what it is in.
 * `minify` is the build `sizes.ts` measures: Vite's minifier on, and its module-preload polyfill, which is no part
 * of a framework, left out. `thane build --prod` always minifies, and so does Angular's production configuration.
 *
 * Usage: bun bench/defects/harness/build.ts <dir> [--dev]
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type Arm, isArm, toolchain } from './arms.ts';

export type Built = { ok: true; dist: string } | { ok: false; stage: string; output: string };

export const armOf = (dir: string): Arm => {
  const arm = readFileSync(join(dir, 'arm'), 'utf8').trim();
  if (!isArm(arm)) throw new Error(`${dir}/arm names no arm: ${arm}`);
  return arm;
};

/** A run directory's packages are its arm's: a link, so that nothing is installed for a run */
export const linkPackages = (dir: string, arm: Arm): void => {
  const link = join(dir, 'node_modules');
  if (existsSync(link)) return;
  const installed = join(toolchain(arm), 'node_modules');
  if (!existsSync(installed)) {
    throw new Error(`The ${arm} arm's packages are not installed: run bun bench/defects/harness/setup.ts`);
  }
  symlinkSync(installed, link, 'junction');
};

export const run = (cmd: string[], cwd: string): { ok: boolean; out: string } => {
  const done = Bun.spawnSync(cmd, { cwd, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' } });
  return { ok: done.exitCode === 0, out: `${done.stdout.toString()}${done.stderr.toString()}` };
};

/** A module of the arm's own packages, which the harness itself does not depend on */
const fromToolchain = async (arm: Arm, name: string): Promise<Record<string, unknown>> =>
  (await import(pathToFileURL(Bun.resolveSync(name, toolchain(arm))).href)) as Record<string, unknown>;

const ENTRY: Record<Exclude<Arm, 'thane' | 'angular'>, string> = {
  react:
    'import { StrictMode, createElement } from "react";\n' +
    'import { createRoot } from "react-dom/client";\n' +
    'import App from "../src/App.tsx";\n' +
    'createRoot(document.getElementById("app")).render(createElement(StrictMode, null, createElement(App)));\n',
  solid:
    'import { render } from "@solidjs/web";\n' +
    'import { createComponent } from "solid-js";\n' +
    'import App from "../src/App.tsx";\n' +
    'render(() => createComponent(App, {}), document.getElementById("app"));\n',
  rx:
    'import { createApp } from "@reactivescript/runtime";\n' +
    'import main from "../src/main.rx";\n' +
    'import * as api from "../src/api.js";\n' +
    'const app = createApp({ root: document.getElementById("app"), api });\n' +
    'app.mount(main(app));\n',
};

const PAGE =
  '<!doctype html><html><head><meta charset="utf-8"><title>app</title></head><body><div id="app"></div>' +
  '<script type="module" src="./entry.js"></script></body></html>\n';

export async function build(dirArg: string, options: { dev?: boolean; minify?: boolean } = {}): Promise<Built> {
  const dir = realpathSync(resolve(dirArg));
  const arm = armOf(dir);
  const dev = options.dev === true;
  const work = join(dir, '.build');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  linkPackages(dir, arm);

  if (arm === 'thane') {
    const cli = join(toolchain(arm), 'node_modules', 'thane', 'dist', 'compiler', 'cli', 'thane.js');
    const built = run(
      [process.execPath, cli, 'build', ...(dev ? [] : ['--prod']), '--out', './.build/dist', '--no-hash-file-names'],
      dir,
    );
    return built.ok ? { ok: true, dist: join(work, 'dist') } : { ok: false, stage: 'thane build', output: built.out };
  }

  if (arm === 'angular') {
    // The CLI's own build of the project's `angular.json`; the application builder writes the page to `browser/`
    const cli = join(toolchain(arm), 'node_modules', '@angular', 'cli', 'bin', 'ng.js');
    const built = run(
      [
        process.execPath,
        cli,
        'build',
        '--configuration',
        dev ? 'development' : 'production',
        '--output-path',
        './.build/dist',
        '--no-progress',
      ],
      dir,
    );
    return built.ok
      ? { ok: true, dist: join(work, 'dist', 'browser') }
      : { ok: false, stage: 'ng build', output: built.out };
  }

  writeFileSync(join(work, 'entry.js'), ENTRY[arm]);
  writeFileSync(join(work, 'index.html'), PAGE);
  try {
    const vite = await fromToolchain(arm, 'vite');
    const plugin = await fromToolchain(arm, arm === 'react' ? '@vitejs/plugin-react' : '@solidjs/vite-plugin');
    await (vite['build'] as (config: object) => Promise<unknown>)({
      root: work,
      configFile: false,
      logLevel: 'silent',
      base: './',
      plugins: [(plugin['default'] as () => unknown)()],
      cacheDir: join(work, '.vite'),
      resolve: {
        dedupe: ['solid-js', '@solidjs/web', '@solidjs/signals', 'react', 'react-dom'],
        ...(dev ? { conditions: ['development', 'browser', 'module', 'import', 'default'] } : {}),
      },
      ...(dev ? { mode: 'development', define: { 'process.env.NODE_ENV': '"development"' } } : {}),
      build: {
        outDir: 'dist',
        emptyOutDir: true,
        minify: options.minify === true,
        ...(options.minify === true ? { modulePreload: { polyfill: false } } : {}),
      },
    });
  } catch (thrown) {
    return { ok: false, stage: 'bundle', output: String((thrown as Error).message ?? thrown) };
  }
  return { ok: true, dist: join(work, 'dist') };
}

if (import.meta.main) {
  const dir = process.argv[2];
  if (dir === undefined) throw new Error('usage: build.ts <dir> [--dev]');
  const built = await build(dir, { dev: process.argv.includes('--dev') });
  if (!built.ok) {
    console.log(`build failed (${built.stage}):\n${built.output}`);
    process.exit(1);
  }
  console.log(`built ${built.dist}`);
}
