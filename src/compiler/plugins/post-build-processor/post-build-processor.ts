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
import type { BuildConfig } from '../../cli/types.js';
import type { BuildContext } from '../../types.js';

import { mirrorChanges, recursivelyCopyAssetsIntoDist, watchFileForChanges, type CopySkip } from './file-copy.js';
import { gzipDistFiles } from './compression.js';
import { DevServer } from './dev-server.js';
import { printSizes } from './console-reporting.js';
import { renameSelectorsInHtml } from '../minification/selector-minifier.js';
import { minifyHTML } from '../minification/template-minifier.js';
import { routePages, routeTablesOf } from '../router-typegen/route-head.js';
import { attributeValue } from '../../utils/html-attributes.js';
import { preloadsOf, withModulePreloads } from './module-preloads.js';
import type { HotUpdate } from '../../cli/hot-updates.js';
import { FALLBACK_PAGE, prerender, type PrerenderPage } from '../../cli/prerender/prerender.js';

const NAME = PLUGIN_NAME.POST_BUILD;

export interface PostBuildOptions extends BuildConfig {
  buildContext: BuildContext;
  /**
   * `thane dev`: the hot updates of a rebuild, sent to the open pages instead of a reload (null: reload).
   * The output folder is emptied before the first build only, so that the pages' chunks stay.
   */
  hotUpdates?: (() => Promise<HotUpdate[] | null>) | undefined;
}

export const PostBuildPlugin = (config: PostBuildOptions): Plugin => {
  const { outDir, isProd, serve, buildContext, hotUpdates } = config;
  const { projectRoot } = buildContext;
  /** The address of an output file: the build writes them into one folder */
  const addressOf = (output: string): string => `${config.base.replace(/\/$/, '')}/${path.basename(output)}`;

  // `thane dev`: the output files of earlier builds are kept, for the pages still open on them, in the project's
  // generated folder, under a name of the output folder's own
  const keptDir = hotUpdates
    ? path.join(
        projectRoot,
        '.thane',
        'dev',
        createHash('sha1').update(path.resolve(outDir)).digest('hex').slice(0, 12),
      )
    : undefined;
  if (keptDir) refuseLinks(projectRoot, keptDir);

  const devServer = new DevServer({ ...config, distDir: outDir, keptDir });
  /** What is watched for the server, each with the end of its watch */
  const watched = new Map<string, () => void>();

  /** The last build's output files with what each imports, and those of them that are the page's entry scripts */
  let builtOutputs: Metafile['outputs'] = {};
  let entryOutputs: string[] = [];
  /** Whether the last build wrote an output file of this name */
  const isBuilt = (name: string): boolean => Object.keys(builtOutputs).some((output) => path.basename(output) === name);
  /** The pages the last build wrote: one for each static route, or the one page of an app without routes */
  let writtenPages: PrerenderPage[] = [];

  /**
   * The output index.html: relay script (dev server), entry scripts, selector renames, minified in prod. The
   * entry scripts are named here and nowhere else: the output file of an entry has the hash of its content.
   */
  const renderIndexHtml = async (): Promise<string> => {
    const source = await fs.promises.readFile(config.inputHTMLFilePath, 'utf8');
    if (!/<\/head>/i.test(source)) {
      throw new Error(
        `${config.inputHTMLFilePath} has no </head>, and the build writes the app's script in front of it: ` +
          'give the page a <head>…</head>.',
      );
    }
    let html = serve && !isProd ? DevServer.injectBrowserRelayScript(source, devServer.currentBuild) : source;
    // One level deeper than </head>
    html = html.replace(/([ \t]*)(<\/head>)/i, (_, indent: string, close: string) => {
      const script = (output: string): string =>
        `${indent}  <script type="module" src="${attributeValue(addressOf(output))}"></script>\n`;
      return entryOutputs.map(script).join('') + indent + close;
    });
    if (buildContext.selectorMap) html = renameSelectorsInHtml(html, buildContext.selectorMap);
    return isProd ? minifyHTML(html) : html;
  };

  /**
   * `page` with the scripts it needs named in its head, for the browser to fetch beside the entry
   * (module-preloads.ts): the files the entry imports, and the file the route's component is loaded from with
   * the files that one imports. A build of one file has none to name, and its page is as it was.
   */
  const withPreloads = (page: string, component: string | null): string =>
    withModulePreloads(page, preloadsOf(builtOutputs, entryOutputs, component).map(addressOf));

  /**
   * Write the output's pages. A production build writes every static route's own page beside the root index.html
   * (`about/index.html`), with the route's head in it, for crawlers and link-preview bots that do not
   * run JavaScript; the root index.html gets the head of `/`. Each page of a production build names its
   * scripts (withPreloads): the root index.html those of `/`, as it is that route's page, and the entry's alone
   * in an app without one. With `--prerender` each is then written again with the content the app shows on it.
   */
  const writePages = async (): Promise<void> => {
    const html = await renderIndexHtml();
    let root = isProd ? withPreloads(html, null) : html;
    const routes: PrerenderPage[] = [];
    if (isProd) {
      const { tables } = await routeTablesOf(config.entryPoints, projectRoot);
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
          const file = path.join(outDir, page.file);
          // routePages leaves out a route whose name is no folder's: nothing is written outside the output folder
          if (!isInside(outDir, file)) continue;
          refuseLinks(outDir, file);
          await fs.promises.mkdir(path.dirname(path.resolve(file)), { recursive: true });
          await fs.promises.writeFile(file, pageHtml, 'utf8');
          written++;
        }
      }
      if (written > 0) logger.info(NAME, `Wrote the head of ${written} static route(s) into their own index.html`);
    }
    await fs.promises.writeFile(config.outputHTMLFilePath, root, 'utf8');
    const before = writtenPages;
    writtenPages = routes.length > 0 ? routes : [{ route: '/', file: 'index.html' }];
    // The page of a route that is gone
    for (const { file } of before) {
      if (file === 'index.html' || writtenPages.some((page) => page.file === file)) continue;
      await fs.promises.rm(path.join(outDir, file), { force: true });
    }
    if (!buildContext.prerender) return;

    const { publicInputDir, base } = config;
    const ownFallback = !!publicInputDir && fs.existsSync(path.join(publicInputDir, FALLBACK_PAGE));
    const { written, notes } = await prerender({ distDir: outDir, base, pages: writtenPages, ownFallback });
    for (const note of notes) logger.warn(NAME, `Prerender: ${note}`);
    logger.info(NAME, `Prerendered ${written.length} of ${writtenPages.length} page(s)`);
  };

  /** Empties the output folder, where it is the build's own to empty */
  const prepareOutDir = async (): Promise<void> => {
    if (!fs.existsSync(outDir)) return;
    if (config.emptyOutDir && (config.emptyOutside || ownsOutDir(outDir, projectRoot))) return emptyFolder(outDir);
    const link = await fileLinkOutOf(outDir);
    if (link) {
      throw new Error(`${link} is a link to a file outside the output folder, which a build writes into: remove it.`);
    }
    if (config.emptyOutDir && (await fs.promises.readdir(outDir)).length > 0) {
      logger.warn(
        NAME,
        `The output folder ${outDir} is outside the project, or is a link, and was not emptied: ` +
          'what earlier builds wrote stays in it. --empty-out-dir on the command line empties it.',
      );
    }
  };

  let publicIndexWarned = false;

  /** Copies the public folder and the assets, and has `thane dev` and `thane serve` watch them */
  const copyFolders = async (): Promise<void> => {
    const { publicInputDir, assetsInputDir, assetsOutputDir } = config;
    if (assetsOutputDir) refuseLinks(outDir, assetsOutputDir);
    if (publicInputDir && !publicIndexWarned && fs.existsSync(path.join(publicInputDir, 'index.html'))) {
      logger.warn(NAME, `${publicInputDir}/index.html is not copied: the build writes index.html from --html`);
      publicIndexWarned = true;
    }
    const folders: [from: string | undefined, to: string | undefined, skip?: CopySkip][] = [
      [publicInputDir, outDir, (relativePath) => relativePath === 'index.html' || isBuilt(relativePath)],
      [assetsInputDir, assetsOutputDir],
    ];
    const notCopied: string[] = [];
    for (const [from, to, skip] of folders) {
      if (!from || !to) continue;
      // Watched from before the copy: a change during it is copied after
      if (serve && !watched.has(to) && fs.existsSync(from)) {
        watched.set(
          to,
          mirrorChanges(from, to, () => devServer.reloadPages(), skip, projectRoot),
        );
      }
      // A link in a copied folder is followed inside the project only (file-copy.ts)
      notCopied.push(...(await recursivelyCopyAssetsIntoDist(from, to, skip, projectRoot)));
    }
    // A site that is deployed without one of its files is not the site that was built: _headers, a font
    if (notCopied.length > 0 && isProd && !serve) {
      throw new Error(`${notCopied.length} file(s) were not copied into ${outDir}:\n${notCopied.join('\n')}`);
    }
  };

  /** Starts the server with the first build; the pages that are open on it follow each later one */
  const serveBuild = async (): Promise<void> => {
    if (!devServer.isStarted) devServer.start();
    else if (!isProd) {
      const updates = await hotUpdates?.();
      if (updates) devServer.hotUpdate(updates);
      else devServer.reloadPages();
    }
  };

  return {
    name: NAME,
    setup(build) {
      let emptiedOnce = false;

      build.onStart(async () => {
        // A folder that is served is emptied once: it holds the last build that succeeded until the next one has.
        // The bundler takes away the scripts that a later build does not write, and writePages the pages
        if (!serve || !emptiedOnce) await prepareOutDir();
        emptiedOnce = true;
        // Resolved: on Windows, Bun fails to make a folder that is there already when its path starts with `..`
        await fs.promises.mkdir(path.resolve(outDir), { recursive: true });
      });

      build.onEnd(async ({ metafile }) => {
        // The copies first, and none over a script: a file the build writes (index.html, a bundle, a route's page) wins
        if (metafile) builtOutputs = metafile.outputs;
        await copyFolders();
        if (metafile) {
          const outputs = Object.keys(builtOutputs);
          // Entry points arrive relative from a CLI flag and absolute from a config file, while the
          // metafile always reports them relative to the working directory: compare resolved paths.
          const entries = new Set(config.entryPoints.map((entry) => path.resolve(entry)));
          entryOutputs = outputs.filter((output) => {
            const { entryPoint } = builtOutputs[output]!;
            return entryPoint !== undefined && entries.has(path.resolve(entryPoint));
          });
          if (serve) {
            const inDist = (output: string): string => path.relative(outDir, output).replaceAll('\\', '/');
            // Every output is named by its content, but an entry and its source map without --hash-file-names
            const plain = new Set(config.hashFileNames ? [] : entryOutputs.flatMap((file) => [file, `${file}.map`]));
            devServer.namedByContent(outputs.filter((output) => !plain.has(output)).map(inDist));
            if (!isProd) devServer.built(outputs.map(inDist));
          }
          await writePages();
          if (config.useGzip) await gzipDistFiles(outDir, isProd);
          printSizes([...outputs.map((output) => path.basename(output)), 'index.html'], outDir, config.useGzip);
          if (serve) await serveBuild();
        }

        const { inputHTMLFilePath } = config;
        if (serve && !watched.has(inputHTMLFilePath)) {
          const changed = async (): Promise<void> => {
            console.info(consoleColors.blue, 'index.html changed, reloading...');
            await writePages();
            devServer.reloadPages();
          };
          watched.set(
            inputHTMLFilePath,
            watchFileForChanges(inputHTMLFilePath, () => {
              changed().catch((error: Error) => logger.error(NAME, error.message));
            }),
          );
        }
      });

      build.onDispose(() => {
        for (const end of watched.values()) end();
        watched.clear();
        devServer.stop();
      });
    },
  };
};
