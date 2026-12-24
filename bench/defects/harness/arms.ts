/**
 * The five arms: what each framework's agent is given, and where its tools are. An arm's packages are installed
 * once in `toolchains/<arm>` (harness/setup.ts) and every run directory links to them, so an agent starts with
 * a project that already builds. Each arm's agent may read the documentation its framework's npm package ships
 * and nothing else: that is the one rule for what an arm is given.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Arm = 'react' | 'solid' | 'rx' | 'thane' | 'angular';
export const ARMS: Arm[] = ['react', 'solid', 'rx', 'thane', 'angular'];
export const SPECS = ['catalogue', 'cart', 'stock', 'pages', 'desk', 'form', 'undo'] as const;
export type Spec = (typeof SPECS)[number];

export const HARNESS = dirname(fileURLToPath(import.meta.url));
/** bench/defects */
export const ROOT = resolve(HARNESS, '..');
/** the repository's root: the Thane arm is the Thane of this working tree, packed as npm would get it */
export const REPO = resolve(ROOT, '..', '..');
export const toolchain = (arm: Arm): string => join(ROOT, 'toolchains', arm);
/** Svelte is no arm. Its packages are installed for one column of the size table: a counter (sizes.ts) */
export const SVELTE = join(ROOT, 'toolchains', 'svelte');
export const specDir = (spec: string): string => join(ROOT, 'specs', spec);

export const isArm = (name: string): name is Arm => (ARMS as string[]).includes(name);
export const isSpec = (name: string): name is Spec => (SPECS as readonly string[]).includes(name);

/** The project settings of React and Solid. What code may be written follows a new Vite project: ES2023, and `.ts` in an import */
const TSCONFIG = (jsx: Record<string, string>): string =>
  JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2023',
        module: 'ESNext',
        moduleResolution: 'bundler',
        allowImportingTsExtensions: true,
        ...jsx,
        strict: true,
        noEmit: true,
        allowJs: true,
        checkJs: false,
        skipLibCheck: true,
        lib: ['ES2023', 'DOM', 'DOM.Iterable'],
      },
      include: ['src'],
    },
    null,
    2,
  ) + '\n';

/**
 * The project files of `toolchains/angular/project`, by their path in a run directory: what `ng new` writes, less
 * the router, the unit tests, the public folder with its icon and the editor's files, none of which the app uses
 */
const ANGULAR_PROJECT = join(ROOT, 'toolchains', 'angular', 'project');
const projectFiles = (dir: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [relative(dir, path).replace(/\\/g, '/'), readFileSync(path, 'utf8').replace(/\r\n/g, '\n')];
      }),
  );

export interface ArmFacts {
  /** the name a results table gives the arm */
  title: string;
  /** the file the agent must write, which the harness mounts */
  entry: string;
  /** the declaration of `src/api.js` the arm reads: a spec has one for TypeScript and one for .rx */
  apiTypes: 'api.d.ts' | 'api.d.rx';
  /** files a new run directory gets besides the brief, the API and the tests */
  files: Record<string, string>;
  /** the prompt's sentences on what the app is written in, how it is mounted and where its documentation is */
  language: string;
  /** what `./check` runs, as the prompt names it */
  checker: string;
  /**
   * The console error by which the framework reports an error it caught and the app did not handle, when it catches
   * errors itself: a test counts it as an error the page did not catch, as it counts one that reaches the window
   */
  caught?: RegExp;
}

export const FACTS: Record<Arm, ArmFacts> = {
  react: {
    title: 'React 19',
    entry: 'src/App.tsx',
    apiTypes: 'api.d.ts',
    files: { 'tsconfig.json': TSCONFIG({ jsx: 'react-jsx' }) },
    language:
      'React 19 with TypeScript: `src/App.tsx` must default-export the root component (it is mounted with ' +
      '`createRoot` under `StrictMode`). You may add files under `src/`. Installed packages you may use: react, ' +
      'react-dom, @tanstack/react-query.',
    checker:
      "the TypeScript compiler (strict) and ESLint with eslint-plugin-react-hooks' recommended rules (including " +
      "the React Compiler's)",
  },
  solid: {
    title: 'Solid 2.0',
    entry: 'src/App.tsx',
    apiTypes: 'api.d.ts',
    files: { 'tsconfig.json': TSCONFIG({ jsx: 'preserve', jsxImportSource: '@solidjs/web' }) },
    language:
      'Solid 2.0 with TypeScript: `src/App.tsx` must default-export the root component (it is mounted with ' +
      '`render` from `@solidjs/web`). You may add files under `src/`. Installed packages you may use: solid-js, ' +
      '@solidjs/web. Solid 2.0 is newer than most training data and differs from Solid 1.x and from React. Its ' +
      'own documentation is `node_modules/solid-js/CHEATSHEET.md` and the files of ' +
      '`node_modules/solid-js/skills/`: read them first.',
    checker: "the TypeScript compiler (strict) and ESLint with eslint-plugin-solid's Solid 2 rules (`v2` config)",
  },
  rx: {
    title: 'ReactiveScript',
    entry: 'src/main.rx',
    apiTypes: 'api.d.rx',
    files: {},
    language:
      'ReactiveScript (`.rx`), a new language that compiles to Solid 2.0. Little about it is online. Its guide is ' +
      'in `node_modules/@reactivescript/compiler/guide/`: read `language.md` (the language on one page) and ' +
      '`async.md` (reading from and writing to a server) first; `reference.md` has the grammar and the rules on ' +
      'one page, `diagnostics.md` every compiler message with its fix, and `libraries.md` how a JavaScript module ' +
      'is declared in a `.d.rx` file and used. The guide names a `spec/` directory, `examples/` and the commands ' +
      "`rxc` and `rx-tsc`: none of them is installed, and `./check` is the compiler's checker. `src/main.rx` " +
      "must be the program's entry, `export default component App() { … }`; you may add `.rx` modules under " +
      '`src/`. Import the backend from "./api": loaders with `import pure { … } from "./api"`, functions that ' +
      'write, and types, with `import { … } from "./api"`.',

    checker: "the ReactiveScript compiler's checker",
  },
  thane: {
    title: 'Thane',
    entry: 'src/app/app.component.ts',
    apiTypes: 'api.d.ts',
    files: {
      'tsconfig.json': JSON.stringify({ extends: 'thane/tsconfig.json' }, null, 2) + '\n',
      'index.html':
        '<!DOCTYPE html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <title>app</title>\n  </head>\n  <body></body>\n</html>\n',
      'src/main.ts': "import { mount } from 'thane';\nimport { App } from './app/app.component.js';\n\nmount(App);\n",
    },
    language:
      'Thane with TypeScript, a framework whose compiler turns `html` templates into DOM code. Little about it ' +
      'is online, and it differs from React, Solid and Lit. Its guide is `AGENTS.md` in this directory: read it ' +
      'first. This directory is a project as `thane init` makes one: `src/main.ts` (given; do not change it) ' +
      'mounts `App`, which `src/app/app.component.ts` must export. You may add files under `src/`. The only ' +
      'installed package is thane. Import the backend from `src/api.js` (`../api.js` from the app component).',
    checker: '`thane check`: the TypeScript compiler (strict), and the rules and template checks of the Thane compiler',
  },
  angular: {
    title: 'Angular 22',
    entry: 'src/app/app.ts',
    apiTypes: 'api.d.ts',
    files: projectFiles(ANGULAR_PROJECT),
    language:
      'Angular 22 with TypeScript. This directory is a project as `ng new` makes one (standalone components, ' +
      'zoneless, no router): `src/main.ts` (given; do not change it) bootstraps `App` with the providers of ' +
      '`src/app/app.config.ts`, and `src/app/app.ts` must export `App`, the root component, whose selector is ' +
      '`app-root`. You may add files under `src/`. Installed packages you may use: @angular/core, @angular/common, ' +
      '@angular/forms, @angular/platform-browser, rxjs. `AGENTS.md` in this directory is the guide `ng new` writes ' +
      "for a coding agent, Angular's best practices: read it first. Import the backend from `src/api.js` " +
      '(`../api.js` from the app component).',
    checker:
      'the Angular compiler (`ngc`: TypeScript, strict, and the templates type-checked with `strictTemplates`) and ' +
      "ESLint with angular-eslint's recommended rules for TypeScript and for templates",
    // Angular catches an error of a listener, of rendering or of an effect, and with the global listeners `ng new`
    // provides an unhandled rejection too, and hands it to its ErrorHandler, which logs it as `ERROR <error>`
    caught: /^ERROR\b/,
  },
};
