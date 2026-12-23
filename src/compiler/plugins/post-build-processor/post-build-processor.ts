/**
 * Post-Build Processor — orchestrates file copying, compression, HTML templating,
 * dev server, page reloads, and console reporting after the bundler completes.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Metafile, Plugin } from '../../bundler.js';
import { PLUGIN_NAME, consoleColors, isInside, logger, refuseLinks } from '../../utils/index.js';
import { emptyFolder, fileLinkOutOf, ownsOutDir } from '../../cli/out-dir.js';
import type { BuildContext } from '../../types.js';

import {
  recursivelyCopyAssetsIntoDist,
  watchAndRecursivelyCopyAssetsIntoDist,
  watchFileForChanges,
} from './file-copy.js';
import { gzipDistFiles } from './compression.js';
import { DevServer } from './dev-server.js';
import { collectFileSizes, printAllFileSizes, printTotalSizes } from './console-reporting.js';
import { minifySelectorsInHTML } from '../minification/minification.js';
import { minifyHTML } from '../minification/template-minifier.js';
import { routePages, routeTablesOf } from '../router-typegen/route-head.js';
import { attributeValue, preloadsOf, withModulePreloads } from './module-preloads.js';
import type { HotUpdate } from '../../cli/hot-updates.js';
import { prerender, type PrerenderPage } from '../../cli/prerender/prerender.js';

const NAME = PLUGIN_NAME.POST_BUILD;

export interface PostBuildOptions {
  distDir: string;
  inputHTMLFilePath: string;
  outputHTMLFilePath: string;
  /** Build entry points (e.g. `['./src/main.ts']`). Used to derive hashed output filenames for script injection. */
  entryPoints: string[];
  assetsInputDir?: string | undefined;
  assetsOutputDir?: string | undefined;
  /** A folder whose files are copied to the root of `distDir`, `index.html` at its root excepted */
  publicInputDir?: string | undefined;
  serve?: boolean | undefined;
  isProd?: boolean | undefined;
  useGzip?: boolean | undefined;
  /** A production build: each page is written again with the content the app shows on it (cli/prerender) */
  prerender?: boolean | undefined;
  buildContext?: BuildContext | undefined;
  port?: number | undefined;
  open?: boolean | undefined;
  host?: string | undefined;
  emptyOutDir?: boolean | undefined;
  /** Empty an output folder outside the project, or one that is a link (cli/out-dir.ts) */
  emptyOutside?: boolean | undefined;
  /** Whether the entry files are named by the hash of their content (default: true). A chunk always is. */
  hashFileNames?: boolean | undefined;
  /**
   * `thane dev`: the hot updates of a rebuild, sent to the open pages instead of a reload (null: reload).
   * The output folder is emptied before the first build only, so that the pages' chunks stay.
   */
  hotUpdates?: (() => Promise<HotUpdate[] | null>) | undefined;
  base?: string | undefined;
}

export const PostBuildPlugin = (options: PostBuildOptions): Plugin => {
  const config = options;
  let totalBundleSizeInBytes = 0;
  let fileSizeLog: { fileName: string; sizeInBytes: number }[] = [];
  const cleanupCallbacks = new Set<() => void>();

  // `thane dev`: the output files of earlier builds are kept, for the pages still open on them, in the project's
  // generated folder, under a name of the output folder's own
  const keptDir =
    config.hotUpdates && config.buildContext
      ? path.join(
          config.buildContext.projectRoot,
          '.thane',
          'dev',
          createHash('sha1').update(path.resolve(config.distDir)).digest('hex').slice(0, 12),
        )
      : undefined;

  if (keptDir) refuseLinks(config.buildContext!.projectRoot, keptDir);

  const devServer = new DevServer({
    distDir: config.distDir,
    isProd: config.isProd,
    useGzip: config.useGzip,
    port: config.port,
    open: config.open,
    host: config.host,
    keptDir,
  });

  let watchersStarted = false;
  let publicIndexWarned = false;
  const skipPublicIndex = (relativePath: string): boolean => relativePath === 'index.html';
  let cachedHashedFileNames: Record<string, string> = {};
  /** The last build's output files with what each imports, and those of them that are the page's entry scripts */
  let builtOutputs: Metafile['outputs'] = {};
  let entryOutputs: string[] = [];
  /** The pages the last build wrote: one for each static route, or the one page of an app without routes */
  let writtenPages: PrerenderPage[] = [];

  /**
   * Inject `<script type="module" src="...">` tags into the `<head>` of the HTML
   * for each hashed entry-point output file. Replaces any manual script references
   * in the source HTML — the compiler is the single source of truth for entry scripts.
   */
  const injectEntryScripts = (html: string, hashedNames: Record<string, string | undefined>): string => {
    const fileNames = Object.values(hashedNames).filter(Boolean) as string[];
    if (fileNames.length === 0) return html;
    // Match indentation of </head> and inject scripts with one level deeper indent
    return html.replace(/([ \t]*)<\/head>/, (_, indent: string) => {
      const basePath = (config.base ?? '/').replace(/\/$/, '');
      const lines = fileNames.map(
        (f) => `${indent}  <script type="module" src="${attributeValue(`${basePath}/${f}`)}"></script>`,
      );
      return `${lines.join('\n')}\n${indent}</head>`;
    });
  };

  /** The output index.html: relay script (dev server), entry scripts, selector renames, minified in prod. */
  const renderIndexHtml = async (hashedFileNames: Record<string, string | undefined>): Promise<string> => {
    let data = await fs.promises.readFile(config.inputHTMLFilePath, 'utf8');
    if (config.serve && !config.isProd) {
      data = DevServer.injectBrowserRelayScript(data, devServer.currentBuild);
    }
    data = injectEntryScripts(data, hashedFileNames);
    if (config.buildContext) {
      data = minifySelectorsInHTML(data, config.buildContext);
    }
    return config.isProd ? minifyHTML(data) : data;
  };

  /**
   * `page` with the scripts it needs named in its head, for the browser to fetch beside the entry
   * (module-preloads.ts): the files the entry imports, and the file the route's component is loaded from with
   * the files that one imports. A build of one file has none to name, and its page is as it was.
   */
  const withPreloads = (page: string, component: string | null): string => {
    const basePath = (config.base ?? '/').replace(/\/$/, '');
    const files = preloadsOf(builtOutputs, entryOutputs, component);
    // An output file is addressed by its name, as the entry's script is: the build writes them into one folder
    return withModulePreloads(
      page,
      files.map((file) => `${basePath}/${path.basename(file)}`),
    );
  };

  /**
   * Write the output index.html. A production build writes every static route's own page too
   * (`about/index.html`), with the route's head in it, for crawlers and link-preview bots that do not
   * run JavaScript; the root index.html gets the head of `/`. Each page of a production build names its
   * scripts (withPreloads): the root index.html those of `/`, as it is that route's page, and the entry's alone
   * in an app without one. Returns what the root index.html holds.
   */
  const writeIndexPages = async (html: string): Promise<string> => {
    let root = config.isProd ? withPreloads(html, null) : html;
    const routes: PrerenderPage[] = [];
    if (config.isProd && config.buildContext) {
      const { tables } = await routeTablesOf(config.entryPoints, config.buildContext.projectRoot);
      let written = 0;
      for (const table of tables) {
        for (const note of table.notes) logger.verbose(`[route-head] ${path.basename(table.file)}: ${note}`);
        for (const page of routePages(html, table)) {
          const pageHtml = withPreloads(page.html, page.component);
          routes.push({ route: '/' + page.file.replace(/\/?index\.html$/, ''), file: page.file });
          if (page.file === 'index.html') {
            root = pageHtml;
            continue;
          }
          const file = path.join(config.distDir, page.file);
          // routePages leaves out a route whose name is no folder's: nothing is written outside the output folder
          if (!isInside(config.distDir, file)) continue;
          refuseLinks(config.distDir, file);
          await fs.promises.mkdir(path.dirname(path.resolve(file)), { recursive: true });
          await fs.promises.writeFile(file, pageHtml, 'utf8');
          written++;
        }
      }
      if (written > 0) logger.info(NAME, `Wrote the head of ${written} static route(s) into their own index.html`);
    }
    await fs.promises.writeFile(config.outputHTMLFilePath, root, 'utf8');
    writtenPages = routes.length > 0 ? routes : [{ route: '/', file: 'index.html' }];
    return root;
  };

  /**
   * `--prerender`: the pages just written, written again with the content the app shows on each. Gives what
   * the root index.html then holds.
   */
  const prerenderPages = async (root: string): Promise<string> => {
    const { written, notes } = await prerender({
      distDir: config.distDir,
      base: config.base ?? '/',
      pages: writtenPages,
    });
    for (const note of notes) logger.warn(NAME, `Prerender: ${note}`);
    logger.info(NAME, `Prerendered ${written.length} of ${writtenPages.length} page(s)`);
    return written.includes('index.html') ? fs.promises.readFile(config.outputHTMLFilePath, 'utf8') : root;
  };

  /**
   * Re-process the HTML template and reload the open pages.
   * Used by file watchers when index.html or assets change.
   */
  const reprocessAndReloadHTML = async (): Promise<void> => {
    await writeIndexPages(await renderIndexHtml(cachedHashedFileNames));
    devServer.reloadPages();
  };

  const copyIndexHTMLIntoDistAndStartServer = async (
    hashedFileNames: Record<string, string | undefined>,
  ): Promise<void> => {
    const { isProd, serve, useGzip, distDir } = config;
    let updatedData = await writeIndexPages(await renderIndexHtml(hashedFileNames));
    if (isProd && config.prerender) updatedData = await prerenderPages(updatedData);

    const sizeInBytes = Buffer.byteLength(updatedData, 'utf8');
    totalBundleSizeInBytes += sizeInBytes;
    fileSizeLog.push({ fileName: 'index.html', sizeInBytes });

    if (useGzip) {
      await gzipDistFiles(distDir, isProd);
    }
    const sizes = await collectFileSizes(fileSizeLog, distDir, useGzip);
    printAllFileSizes(sizes);
    printTotalSizes(totalBundleSizeInBytes, sizes, useGzip);

    fileSizeLog.length = 0;

    if (serve && !devServer.isStarted) {
      devServer.start();
    } else if (serve && !isProd) {
      const updates = await config.hotUpdates?.();
      if (updates) devServer.hotUpdate(updates);
      else devServer.reloadPages();
    }
  };

  const processMetafileAndUpdateHTML = async (metafile: Metafile): Promise<void> => {
    const { distDir } = config;
    const outputs = metafile.outputs;

    // Entry points arrive relative from a CLI flag and absolute from a config file, while the
    // metafile always reports them relative to the working directory: compare resolved paths.
    const configuredEntries = new Set(config.entryPoints.map((ep) => path.resolve(ep)));

    // Build a map of configured entry basenames → hashed output filenames.
    // Only includes scripts the user explicitly specified via --entry (not code-split chunks).
    const hashedFileNames: Record<string, string> = {};
    builtOutputs = outputs;
    entryOutputs = [];
    for (const [outputPath, info] of Object.entries(outputs)) {
      const fileName = path.basename(outputPath);
      const fullPath = path.join(distDir, fileName);
      let sizeInBytes = info.bytes;
      try {
        const stats = await fs.promises.stat(fullPath);
        sizeInBytes = stats.size;
      } catch (statErr) {
        logger.verbose(`Could not stat ${fullPath}, using metafile size: ${(statErr as Error).message}`);
      }

      totalBundleSizeInBytes += sizeInBytes;
      fileSizeLog.push({ fileName, sizeInBytes });
      if (info.entryPoint && configuredEntries.has(path.resolve(info.entryPoint))) {
        const entryBasename = path.basename(info.entryPoint, path.extname(info.entryPoint));
        hashedFileNames[entryBasename] = fileName;
        entryOutputs.push(outputPath);
      }
    }

    cachedHashedFileNames = { ...hashedFileNames };
    if (config.serve) {
      const inDist = (output: string): string => path.relative(distDir, output).replaceAll('\\', '/');
      // Every output is named by its content, but an entry and its source map without --hash-file-names
      const plain = new Set(
        config.hashFileNames === false ? entryOutputs.flatMap((file) => [file, `${file}.map`]) : [],
      );
      devServer.namedByContent(
        Object.keys(outputs)
          .filter((output) => !plain.has(output))
          .map(inDist),
      );
      if (!config.isProd) devServer.built(Object.keys(outputs).map(inDist));
    }
    await copyIndexHTMLIntoDistAndStartServer(hashedFileNames);
  };

  return {
    name: NAME,
    setup(build) {
      const { distDir } = config;
      let emptiedOnce = false;

      build.onStart(async () => {
        // A development build empties the folder once: its later builds leave the assets and the public files
        const keepFolder = config.hotUpdates !== undefined && emptiedOnce;
        emptiedOnce = true;
        if (fs.existsSync(distDir) && !keepFolder) {
          const projectRoot = config.buildContext?.projectRoot ?? process.cwd();
          const empties = config.emptyOutDir !== false;
          if (empties && (config.emptyOutside || ownsOutDir(distDir, projectRoot))) {
            await emptyFolder(distDir);
          } else {
            const link = await fileLinkOutOf(distDir);
            if (link) {
              throw new Error(
                `${link} is a link to a file outside the output folder, which a build writes into: remove it.`,
              );
            }
            if (empties && (await fs.promises.readdir(distDir)).length > 0) {
              logger.warn(
                NAME,
                `The output folder ${distDir} is outside the project, or is a link, and was not emptied: ` +
                  'what earlier builds wrote stays in it. --empty-out-dir on the command line empties it.',
              );
            }
          }
        }
        // Resolved: on Windows, Bun fails to make a folder that is there already when its path starts with `..`
        await fs.promises.mkdir(path.resolve(distDir), { recursive: true });
      });

      build.onEnd(async (result) => {
        totalBundleSizeInBytes = 0;

        const { assetsInputDir, assetsOutputDir, publicInputDir, serve, inputHTMLFilePath } = config;
        // A link in a copied folder is followed inside the project only (file-copy.ts)
        const within = config.buildContext?.projectRoot;
        const notCopied: string[] = [];
        if (assetsOutputDir) refuseLinks(distDir, assetsOutputDir);
        // The public folder first: a file the build writes (index.html, a bundle, a route's page) wins
        if (publicInputDir && fs.existsSync(publicInputDir)) {
          if (!publicIndexWarned && fs.existsSync(path.join(publicInputDir, 'index.html'))) {
            logger.warn(NAME, `${publicInputDir}/index.html is not copied: the build writes index.html from --html`);
            publicIndexWarned = true;
          }
          if (serve && !watchersStarted) {
            cleanupCallbacks.add(
              watchAndRecursivelyCopyAssetsIntoDist(
                publicInputDir,
                distDir,
                () => devServer.reloadPages(),
                skipPublicIndex,
                within,
              ),
            );
          } else {
            notCopied.push(...(await recursivelyCopyAssetsIntoDist(publicInputDir, distDir, skipPublicIndex, within)));
          }
        }
        if (assetsInputDir && assetsOutputDir) {
          if (serve && !watchersStarted) {
            cleanupCallbacks.add(
              watchAndRecursivelyCopyAssetsIntoDist(
                assetsInputDir,
                assetsOutputDir,
                () => devServer.reloadPages(),
                undefined,
                within,
              ),
            );
          } else {
            notCopied.push(
              ...(await recursivelyCopyAssetsIntoDist(assetsInputDir, assetsOutputDir, undefined, within)),
            );
          }
        }
        // A site that is deployed without one of its files is not the site that was built: _headers, a font
        if (notCopied.length > 0 && config.isProd && !serve) {
          throw new Error(`${notCopied.length} file(s) were not copied into ${distDir}:\n${notCopied.join('\n')}`);
        }

        if (result.metafile) {
          await processMetafileAndUpdateHTML(result.metafile);
        }

        if (serve && !watchersStarted) {
          cleanupCallbacks.add(
            watchFileForChanges(inputHTMLFilePath, () => {
              console.info(consoleColors.blue, 'index.html changed, reloading...');
              void reprocessAndReloadHTML();
            }),
          );
          watchersStarted = true;
        }
      });

      build.onDispose(() => {
        for (const cleanup of cleanupCallbacks) {
          cleanup();
        }
        cleanupCallbacks.clear();
        devServer.stop();
      });
    },
  };
};
