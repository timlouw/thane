/**
 * Thane Build Runner
 */

import { bundle, createBundler, formatMessages, type BundleOptions, type Message, type Plugin } from '../bundler.js';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { BuildConfig } from './types.js';
import type { BuildContext } from '../types.js';
import { ReportedFailure, displayPath, reportedCount } from '../errors.js';
import {
  ansi,
  consoleColors,
  createBuildContext,
  logger,
  projectRootWarning,
  resolveProjectRoot,
  supportsColor,
} from '../utils/index.js';

import { clearAllDebounceTimers } from '../plugins/post-build-processor/file-copy.js';
import { TSCTypeCheckerPlugin, TypesEndPlugin } from '../plugins/tsc-type-checker/tsc-type-checker.js';
import { createTypeSource, type TypeSource } from '../utils/callee-kinds.js';
import { ComponentPrecompilerPlugin } from '../plugins/component-precompiler/component-precompiler.js';
import { ThaneLinterPlugin } from '../plugins/thane-linter/thane-linter.js';
import { GlobalCSSBundlerPlugin } from '../plugins/global-css-bundler/global-css-bundler.js';
import { MinificationPlugin } from '../plugins/minification/minification.js';
import { PostBuildPlugin } from '../plugins/post-build-processor/post-build-processor.js';
import { routeTablesOf } from '../plugins/router-typegen/route-head.js';
import { listFeaturesOf, type ListFeatures } from '../plugins/reactive-binding-compiler/list-features.js';
import { createHotState } from '../plugins/component-precompiler/hot-modules.js';
import { outDirProblem } from './out-dir.js';
import { buildHotUpdates } from './hot-updates.js';

/**
 * `--analyze`: the bundler's metafile, written after every build and rebuild into `folder`, the project's `.thane`.
 * It names every source file of the project, so it is not written into the folder that is deployed.
 */
export const AnalyzePlugin = (folder: string): Plugin => ({
  name: 'analyze',
  setup(build) {
    build.onEnd(async (result) => {
      if (!result.metafile) return;
      const metafilePath = join(folder, 'metafile.json');
      await mkdir(folder, { recursive: true });
      await writeFile(metafilePath, JSON.stringify(result.metafile, null, 2), 'utf8');
      console.info(consoleColors.blue, `📊 Metafile written to ${metafilePath}`);
    });
  },
});

/**
 * The line of the file as written that reads `lineText`, when there is one such line. The bundler counts the
 * lines of the code it was given, which for a component file is what the compiler made of it: the same
 * statement, some lines further down.
 */
export const lineAsWritten = (file: string, lineText: string): number | null => {
  let lines: string[];
  try {
    lines = readFileSync(file, 'utf8').split(/\r?\n/);
  } catch {
    return null;
  }
  const first = lines.indexOf(lineText);
  return first !== -1 && lines.indexOf(lineText, first + 1) === -1 ? first + 1 : null;
};

/** An error of the bundler's own, at the line its statement has in the file as written */
const asWritten = (error: Message): Message => {
  if (!error.location) return error;
  const line = lineAsWritten(resolve(error.location.file), error.location.lineText);
  return line === null ? error : { ...error, location: { ...error.location, line } };
};

/**
 * What a failed build says at its end. The compiler's plugins print their diagnostics as they find them, and
 * the bundler prints nothing, so each is shown once. This prints the errors that are the bundler's own (an
 * import that does not resolve, a syntax error), which nothing has shown yet, and then one line that counts the
 * build's errors. It runs after every build of `thane dev` too.
 */
export const ReportPlugin = (): Plugin => ({
  name: 'report',
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length === 0) return;
      const unprinted = result.errors.filter((error) => reportedCount(error.detail) === null);
      if (unprinted.length > 0) {
        const shown = formatMessages(unprinted.map(asWritten), { color: supportsColor, displayPath });
        console.error(shown.join('\n'));
      }
      const count = result.errors.reduce((sum, error) => sum + (reportedCount(error.detail) ?? 1), 0);
      console.error(`${ansi.red}Build failed with ${count} error${count === 1 ? '' : 's'}.${ansi.reset}`);
    });
  },
});

/**
 * What a build and a check make before the bundler runs: the project the entry belongs to, its build context, and
 * the source of types its plugins share. An entry that is not there stops both.
 */
export const prepareBuild = async (
  config: BuildConfig,
): Promise<{ projectRoot: string; buildContext: BuildContext; types: TypeSource }> => {
  for (const entry of config.entryPoints) {
    const resolved = resolve(entry);
    if (!existsSync(resolved)) {
      const isDefault = entry === './src/main.ts';
      if (isDefault) {
        throw new Error(
          `Default entry file not found: './src/main.ts'. ` +
            `Either create src/main.ts or specify a custom entry with --entry <path>.`,
        );
      }
      throw new Error(`Entry file not found: '${entry}'. Ensure the --entry path is correct.`);
    }
  }

  const firstEntry = config.entryPoints[0];
  const projectRoot = config.projectRoot ?? (firstEntry ? resolveProjectRoot(firstEntry) : process.cwd());
  const rootWarning = config.projectRoot ? null : projectRootWarning(projectRoot);
  if (rootWarning) logger.warn('build', rootWarning);
  const buildContext = await createBuildContext(projectRoot);
  buildContext.lint = config.lint;
  buildContext.prerender = config.isProd && config.prerender;
  // What a called name is by its type: the type check gives it each build's program, and the linter and the
  // component compiler ask it, for the build's hot updates too
  const types = createTypeSource();
  buildContext.types = types;
  return { projectRoot, buildContext, types };
};

/**
 * The runtime's build constants. A production build leaves out the development checks (a cycle of signals), and
 * the parts of the router its route tables do not use. A development build, and a check, keep them all, so a
 * head field added while `thane dev` runs works at once. So does a production build that `thane serve` rebuilds:
 * what it read before it started says nothing about the routes and the lists of its next build, and a guard added
 * while it runs would otherwise not run, with no message.
 */
export const buildDefines = (
  config: BuildConfig,
  readRouteTables?: Awaited<ReturnType<typeof routeTablesOf>>,
  readLists?: ListFeatures,
): Record<string, string> => {
  const routeTables = config.serve ? undefined : readRouteTables;
  const lists = config.serve ? undefined : readLists;
  return {
    ...config.define,
    __THANE_DEV__: String(!config.isProd),
    // What takes a prerendered page over, which only a production build that prerenders holds. A development
    // build is not minified: given `false` it would keep the code of the branches that are never taken and drop
    // the names that code uses. It gets a name nothing sets instead, which is off when the page runs.
    __THANE_PRERENDER__: config.isProd ? String(config.prerender) : 'globalThis.__THANE_PRERENDER__',
    // The router's head renderer, left out when the routes use no head field but `title`
    __THANE_HEAD__: String(routeTables?.usesHead ?? true),
    // The router's guard and redirect step, left out when no route has canEnter or redirectTo
    __THANE_GUARDS__: String(routeTables?.usesGuards ?? true),
    // The router's link handling, left out when no template (nor index.html) has a plain <a href>
    __THANE_LINKS__: String(routeTables?.usesLinks ?? true),
    // Typed search values (route.search, and search values in href() and navigate()), left out without a schema
    __THANE_SEARCH__: String(routeTables?.usesSearch ?? true),
    // The router's wait for a view transition before it swaps two pages, left out when no module imports viewTransition
    __THANE_TRANSITIONS__: String(routeTables?.usesTransitions ?? true),
    // The list reconciler's code that keeps each row's position, left out when no `repeat()` row has an index
    __THANE_ROW_INDEX__: String(lists?.rowIndex ?? true),
    // The list reconciler's code for a key function, left out when every list's key is a property's name
    __THANE_KEY_FUNCTIONS__: String(lists?.keyFunctions ?? true),
    // What lets the onMount of a list row's component wait until the row is in the document, left out of an app
    // without a list or without an onMount
    __THANE_ROW_MOUNTS__: String(lists ? lists.lists && lists.mounts : true),
  };
};

export async function runBuild(config: BuildConfig): Promise<void> {
  const startTime = performance.now();
  const { projectRoot, buildContext, types } = await prepareBuild(config);
  // Before anything is written or emptied
  const outDir = outDirProblem(config, projectRoot);
  if (outDir) throw new Error(outDir);
  const environment = config.isProd ? 'prod' : 'dev';

  console.info(consoleColors.blue, `Running ${environment} build...`);

  // Templates, stylesheets and selectors are minified by the compiler as it emits them (see
  // plugins/minification); the bundler minifies the JavaScript. Nothing edits the emitted files.
  buildContext.minify = config.isProd;
  // `thane dev` swaps a changed component file in the open page instead of reloading it
  if (config.serve && !config.isProd) buildContext.hot = createHotState();

  // A production build reads the app's lists before it starts, and the compiler checks each list against it. One
  // that `thane serve` rebuilds keeps the whole reconciler: a change may add a list that needs what was left out
  if (config.isProd && !config.serve) buildContext.lists = await listFeaturesOf(config.entryPoints, projectRoot);
  const define = buildDefines(
    config,
    // Read once, like the lists: not for a build that is rebuilt
    config.isProd && !config.serve
      ? await routeTablesOf(config.entryPoints, projectRoot, config.inputHTMLFilePath)
      : undefined,
    buildContext.lists,
  );

  const plugins = [
    TSCTypeCheckerPlugin({ strict: config.strictTypeCheck, projectRoot, types, severities: config.lint }),
    ThaneLinterPlugin({ severities: config.lint, types }),
    ComponentPrecompilerPlugin(buildContext),
    GlobalCSSBundlerPlugin({
      minify: config.isProd,
      selectorMap: () => buildContext.selectorMap,
      hot: buildContext.hot,
    }),
    ...(config.isProd
      ? [
          MinificationPlugin(buildContext, {
            projectRoot,
            htmlPath: config.inputHTMLFilePath,
            outDir: config.outDir,
            entryPoints: config.entryPoints,
          }),
        ]
      : []),
    PostBuildPlugin({
      distDir: config.outDir,
      inputHTMLFilePath: config.inputHTMLFilePath,
      outputHTMLFilePath: config.outputHTMLFilePath,
      entryPoints: config.entryPoints,
      assetsInputDir: config.assetsInputDir,
      assetsOutputDir: config.assetsOutputDir,
      publicInputDir: config.publicInputDir,
      serve: config.serve,
      isProd: config.isProd,
      useGzip: config.useGzip,
      prerender: config.isProd && config.prerender,
      buildContext,
      port: config.port,
      open: config.open,
      host: config.host,
      emptyOutDir: config.emptyOutDir,
      emptyOutside: config.emptyOutside,
      hashFileNames: config.hashFileNames,
      base: config.base,
      hotUpdates: buildContext.hot ? () => buildHotUpdates({ buildContext, define }) : undefined,
    }),
    ...(config.analyze ? [AnalyzePlugin(join(projectRoot, '.thane'))] : []),
    ReportPlugin(),
    TypesEndPlugin(types),
  ];

  // Console and debugger statements are dropped in production builds only.
  const prodDrop: ('console' | 'debugger')[] = [];
  if (config.dropConsole) prodDrop.push('console');
  if (config.dropDebugger) prodDrop.push('debugger');

  // The plugins print their diagnostics, and ReportPlugin what is left: nothing is shown twice
  const buildConfig: BundleOptions = {
    entryPoints: config.entryPoints,
    outdir: config.outDir,
    splitting: config.splitting,
    sourcemap: config.sourcemap,
    hashEntryNames: config.hashFileNames,
    legalComments: config.legalComments,
    define,
    minify: config.isProd,
    ...(config.isProd && prodDrop.length > 0 && { drop: prodDrop }),
    plugins,
  };

  try {
    if (!config.serve) {
      await bundle(buildConfig);
      console.info(consoleColors.green, `\n⏱️  Build completed in ${(performance.now() - startTime).toFixed(2)}ms`);
    } else {
      const bundler = createBundler(buildConfig);
      // The output folder may lie in the project: what the build writes into it starts no build
      await bundler.watch({ root: projectRoot, ignored: [config.outDir] });
      console.info(consoleColors.blue, 'Watching for changes...');

      // Graceful shutdown: the watcher is disposed on SIGINT/SIGTERM, without process.exit(), so that the
      // registered cleanup handlers (beforeExit, close callbacks) run naturally.
      let shuttingDown = false;
      const shutdown = () => {
        if (shuttingDown) return; // guard against duplicate signals
        shuttingDown = true;
        clearAllDebounceTimers();
        bundler.dispose().catch(() => {
          /* ignore dispose errors during shutdown */
        });
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    }
  } catch (err) {
    // A failed build has been printed, error by error and with its count: the failure lists the errors again
    // for whoever called, and the CLI adds nothing
    const errors = (err as { errors?: { detail?: unknown }[] }).errors;
    const message = `Build failed: ${err instanceof Error ? err.message : err}`;
    if (!Array.isArray(errors)) throw new Error(message);
    throw new ReportedFailure(
      message,
      errors.reduce((sum, error) => sum + (reportedCount(error.detail) ?? 1), 0),
    );
  }
}
