/**
 * The bundler: Bun's own (`Bun.build`), and this module is the one place that calls it. The build, the check,
 * the hot updates, the scripts and the tests all bundle through `bundle()` and `createBundler()`.
 *
 * A plugin is set up once and its callbacks run for every build of its bundler, so what it keeps between the
 * builds of `thane dev` lives in its setup. Bun sets a plugin up again for each build: the plugins are therefore
 * set up here, against a recorder, and each build is given what they registered. The same step keeps what Bun's
 * messages have no place for: the plugin an error came from, and its `detail`, by which the compiler knows the
 * errors it has printed itself.
 *
 * Bun compiles for the browsers of today and rewrites no syntax for older ones.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript/ast';
import { parse } from './typescript.js';
import { upwards } from './utils/file-utils.js';

/** Where a message points. `line` counts from 1 and `column` from 0; a line of 0 is the file as a whole. */
export interface MessageLocation {
  file: string;
  line: number;
  column: number;
  length: number;
  lineText: string;
}

/** A message as a plugin gives it */
export interface PartialMessage {
  text: string;
  pluginName?: string;
  location?: (Partial<MessageLocation> & { file: string }) | null;
  /** Kept with the message, for whoever reads the failed build's errors */
  detail?: unknown;
}

/** An error of a build */
export interface Message {
  text: string;
  /** The plugin it came from, and '' for an error of the bundler's own */
  pluginName: string;
  location: MessageLocation | null;
  detail: unknown;
}

type MaybePromise<T> = T | Promise<T>;

export interface OnStartResult {
  errors?: PartialMessage[];
}

export interface OnLoadArgs {
  path: string;
  namespace: string;
}

export interface OnLoadResult {
  contents?: string;
  loader?: 'ts' | 'js' | 'json' | 'css' | 'text';
  errors?: PartialMessage[];
}

export interface OnResolveArgs {
  path: string;
  importer: string;
  namespace: string;
  /** `entry-point-build` for an entry, `import-statement`, `dynamic-import`, … */
  kind: string;
}

export interface OnResolveResult {
  path: string;
  external?: boolean;
  namespace?: string;
}

/** What the bundler read and wrote. Every path is from the working directory, with forward slashes. */
export interface Metafile {
  inputs: Record<string, { bytes: number; imports: { path: string; kind: string; external?: boolean }[] }>;
  outputs: Record<
    string,
    {
      bytes: number;
      inputs: Record<string, { bytesInOutput: number }>;
      imports: { path: string; kind: string; external?: boolean }[];
      exports: string[];
      entryPoint?: string;
    }
  >;
}

export interface OutputFile {
  path: string;
  text: string;
}

export interface BuildResult {
  errors: Message[];
  /** Of a build without errors */
  metafile?: Metafile;
  /** The files of a build that writes none (no `outdir`), the entry's first */
  outputFiles: OutputFile[];
}

export interface PluginBuild {
  /** Before each build. All of them run together, and the build waits for them. */
  onStart(callback: () => MaybePromise<OnStartResult | null | undefined | void>): void;
  /** For each file the filter matches, in the plugins' order, until one gives the file's contents */
  onLoad(
    options: { filter: RegExp },
    callback: (args: OnLoadArgs) => MaybePromise<OnLoadResult | null | undefined>,
  ): void;
  onResolve(
    options: { filter: RegExp },
    callback: (args: OnResolveArgs) => MaybePromise<OnResolveResult | null | undefined>,
  ): void;
  /** After each build, failed or not, in the plugins' order. One that throws adds an error to the build. */
  onEnd(callback: (result: BuildResult) => MaybePromise<void>): void;
  /** When the bundler is disposed */
  onDispose(callback: () => void): void;
}

export interface Plugin {
  name: string;
  setup(build: PluginBuild): void;
}

export interface BundleOptions {
  entryPoints: string[];
  /** The text of modules that are no files, by absolute path: an entry made in memory */
  files?: Record<string, string>;
  /** The folder the files are written into. Without one nothing is written, and the result holds the files. */
  outdir?: string;
  format?: 'esm' | 'cjs';
  splitting?: boolean;
  minify?: boolean;
  sourcemap?: boolean;
  /** The entry files carry the hash of their content in their names (default: true). A chunk always does. */
  hashEntryNames?: boolean;
  legalComments?: 'none' | 'inline' | 'eof' | 'linked' | 'external';
  /** Constants of the code, or a function that gives those of each build, called once the plugins have started it */
  define?: Record<string, string> | (() => Promise<Record<string, string>>);
  drop?: string[];
  plugins?: Plugin[];
}

export interface WatchOptions {
  /** The folder whose sources are watched: the project */
  root: string;
  /** Folders under it that the build writes into, which are not watched */
  ignored?: string[];
}

export interface Bundler {
  /** One build. It resolves for a failed build too: the result holds its errors. */
  rebuild(): Promise<BuildResult>;
  /** Builds, then builds again whenever a source of the last build changes. Resolves after the first build. */
  watch(options: WatchOptions): Promise<void>;
  dispose(): Promise<void>;
}

/** What `bundle()` rejects with: the failed build's errors */
export class BundleFailure extends Error {
  constructor(readonly errors: Message[]) {
    const shown = errors.slice(0, 5).map((error) => {
      const at = error.location;
      const where = at ? `${at.file}${at.line > 0 ? `:${at.line}:${at.column}` : ''}` : 'error';
      return `\n${where}: ERROR: ${error.pluginName ? `[plugin: ${error.pluginName}] ` : ''}${error.text}`;
    });
    const more = errors.length > shown.length ? '\n...' : '';
    super(`Build failed with ${errors.length} error${errors.length === 1 ? '' : 's'}:${shown.join('')}${more}`);
    this.name = 'BundleFailure';
  }
}

const toMessage = (partial: PartialMessage, pluginName: string): Message => ({
  text: partial.text,
  pluginName: partial.pluginName ?? pluginName,
  location: partial.location
    ? {
        file: partial.location.file,
        line: partial.location.line ?? 0,
        column: partial.location.column ?? 0,
        length: partial.location.length ?? 0,
        lineText: partial.location.lineText ?? '',
      }
    : null,
  detail: partial.detail,
});

/** What a callback threw, as an error of the build: the thrown value is its `detail` */
const thrownMessage = (error: unknown, pluginName: string, file?: string): Message =>
  toMessage(
    { text: error instanceof Error ? error.message : String(error), detail: error, location: file ? { file } : null },
    pluginName,
  );

/** The project's scripts, which may import a macro: in a package Bun runs none */
const PROJECT_SCRIPT = /^(?!.*[\\/]node_modules[\\/]).*\.[cm]?[jt]sx?$/;

/**
 * An import of a macro, `with { type: 'macro' }` or from `macro:…`: Bun runs a macro's code on the machine that
 * builds, and a build reads the project's code and runs none of it.
 */
const macroImport = (file: string, source: string): PartialMessage | undefined => {
  if (!source.includes('macro')) return undefined;
  const parsed = parse(file, source);
  const found = parsed.statements.find(
    (statement): statement is ts.ImportDeclaration =>
      ts.isImportDeclaration(statement) &&
      ((ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text.startsWith('macro:')) ||
        !!statement.attributes?.attributes.some(({ value }) => ts.isStringLiteral(value) && value.text === 'macro')),
  );
  if (!found) return undefined;
  const start = found.getStart(parsed);
  const { line, character } = parsed.getLineAndCharacterOfPosition(start);
  return {
    text: "A macro runs the project's code while the project is built, and a build runs none of it. Import the module without `type: 'macro'`, or write what the macro gives into a file.",
    location: {
      file,
      line: line + 1,
      column: character,
      length: found.end - start,
      lineText: source.split(/\r?\n/)[line]!,
    },
  };
};

interface Hooks {
  starts: { plugin: string; run: Parameters<PluginBuild['onStart']>[0] }[];
  loads: { plugin: string; filter: RegExp; run: Parameters<PluginBuild['onLoad']>[1] }[];
  resolves: { plugin: string; filter: RegExp; run: Parameters<PluginBuild['onResolve']>[1] }[];
  ends: { plugin: string; run: Parameters<PluginBuild['onEnd']>[0] }[];
  disposes: (() => void)[];
}

const setUp = (plugins: readonly Plugin[]): Hooks => {
  const hooks: Hooks = { starts: [], loads: [], resolves: [], ends: [], disposes: [] };
  for (const plugin of plugins) {
    plugin.setup({
      onStart: (run) => void hooks.starts.push({ plugin: plugin.name, run }),
      onLoad: ({ filter }, run) => void hooks.loads.push({ plugin: plugin.name, filter, run }),
      onResolve: ({ filter }, run) => void hooks.resolves.push({ plugin: plugin.name, filter, run }),
      onEnd: (run) => void hooks.ends.push({ plugin: plugin.name, run }),
      onDispose: (run) => void hooks.disposes.push(run),
    });
  }
  return hooks;
};

/** The key by which an error a plugin gave is found again among the build's messages */
const errorKey = (text: string, file: string | undefined): string => `${file ? path.resolve(file) : ''}\n${text}`;

/** What the plugins gave for one build, which Bun may be asked to run twice */
interface Given {
  /** Their errors, by `errorKey` */
  errors: Map<string, Message[]>;
  /** What each `onLoad` gave, by its place and the file: a second run compiles and reports nothing again */
  loads: Map<string, import('bun').OnLoadResult | undefined>;
}

/**
 * The hooks as one plugin of Bun's. An error a callback returns or throws goes to Bun without what Bun does not
 * carry, and is kept in `given` under its text and file.
 */
const asBunPlugin = (hooks: Hooks, given: Given): import('bun').BunPlugin => ({
  name: 'thane',
  setup(build) {
    const give = (message: Message): import('bun').PluginMessage => {
      const key = errorKey(message.text, message.location?.file);
      given.errors.set(key, [...(given.errors.get(key) ?? []), message]);
      const at = message.location;
      return {
        text: message.text,
        location: at && {
          file: at.file,
          ...(at.line > 0 && { line: at.line, column: at.column, length: at.length, lineText: at.lineText }),
        },
      };
    };
    // Before every other: a file that Bun has read has had its macros run
    build.onLoad({ filter: PROJECT_SCRIPT }, async ({ path: file }) => {
      const problem = macroImport(file, await fs.promises.readFile(file, 'utf8').catch(() => ''));
      return problem && { contents: '', errors: [give(toMessage(problem, 'thane'))] };
    });
    hooks.loads.forEach(({ plugin, filter, run }, place) => {
      const load = async (args: OnLoadArgs): Promise<import('bun').OnLoadResult | undefined> => {
        try {
          const result = await run(args);
          if (!result) return undefined;
          if (result.errors?.length) {
            // A file with an error has no contents: Bun reads none, and the build fails
            return { contents: '', errors: result.errors.map((error) => give(toMessage(error, plugin))) };
          }
          if (result.contents === undefined) return undefined;
          return { contents: result.contents, ...(result.loader && { loader: result.loader }) };
        } catch (error) {
          return { contents: '', errors: [give(thrownMessage(error, plugin, args.path))] };
        }
      };
      build.onLoad({ filter }, async ({ path: file, namespace }) => {
        const key = `${place}\n${namespace}\n${file}`;
        if (!given.loads.has(key)) given.loads.set(key, await load({ path: file, namespace }));
        return given.loads.get(key);
      });
    });
    build.onLoad({ filter: NO_LOADER }, (args) => ({
      contents: '',
      errors: [
        {
          text: `No loader is configured for "${path.extname(args.path)}" files: ${args.path}`,
          location: { file: args.path },
        },
      ],
    }));
    for (const { filter, run } of hooks.resolves) {
      build.onResolve({ filter }, async (args) => (await run(args)) ?? undefined);
    }
    // It answers nothing, and each import is resolved as without it. But Bun, once it has asked a plugin, goes on
    // past an import that does not resolve; without one it reads nothing that the file with that import imports,
    // and a build names the missing files of one source at a time ("names every import that does not resolve")
    build.onResolve({ filter: /.*/ }, () => undefined);
  },
});

const fromWorkingDir = (file: string): string => path.relative(process.cwd(), file).replaceAll('\\', '/');

/** The files of a build that are its entries */
const entriesOf = (output: import('bun').BuildOutput) => output.outputs.filter((file) => file.kind === 'entry-point');

/**
 * A file of the build by its place in the output folder, which is what tells it from the others. Bun gives an output's
 * whole path and the metafile its path from that folder, and two whole paths of one file can differ: Windows takes a
 * drive's letter both ways, and a terminal in `c:\app` gives another path than Bun, which writes `C:\app`.
 */
const inOutdir = (outdir: string | undefined, file: string): string =>
  path.relative(outdir ?? '', path.resolve(outdir ?? '', file));

/** Whether a file of the build loads an entry: a page with an `import()` of the app's own entry file */
const loadsAnEntry = (output: import('bun').BuildOutput, outdir: string | undefined): boolean => {
  const entries = new Set(entriesOf(output).map((file) => inOutdir(outdir, file.path)));
  return Object.values(output.metafile!.outputs).some(({ imports }) =>
    imports.some((imported) => entries.has(inOutdir(outdir, imported.path))),
  );
};

/**
 * Gives each entry's file the hash of its content in its name, as Bun gives every chunk, and returns the new
 * paths by the files' old places in the output folder (see inOutdir).
 *
 * Bun would do it (`[hash]` in the entry's name), and then it folds the code that the entry shares with its lazy
 * pages into the entry: each page names the entry and the entry each page, so a change to one page is a new name
 * for all of them, and a visitor fetches every page again. An entry named without a hash (`main-.js`, which is no
 * file of the project's) leaves that code in a chunk of its own. No other file of the build names the entry then,
 * only index.html, so it can be named last.
 */
const nameEntries = async (
  output: import('bun').BuildOutput,
  outdir: string | undefined,
  written: boolean,
): Promise<Map<string, string>> => {
  const names = new Map<string, string>();
  for (const file of entriesOf(output)) {
    const text = await file.text();
    const extension = path.extname(file.path);
    const hash = Bun.hash(text).toString(36).padStart(8, '0').slice(-8);
    const named = file.path.slice(0, -extension.length) + hash + extension;
    names.set(inOutdir(outdir, file.path), named);
    if (file.sourcemap) names.set(inOutdir(outdir, file.sourcemap.path), `${named}.map`);
    if (!written) continue;
    if (file.sourcemap) {
      // The last line links the map by its name
      const link = `${path.basename(file.sourcemap.path)}`;
      const at = text.lastIndexOf(link);
      fs.writeFileSync(file.path, `${text.slice(0, at)}${path.basename(named)}.map${text.slice(at + link.length)}`);
      fs.renameSync(file.sourcemap.path, `${named}.map`);
    }
    fs.renameSync(file.path, named);
  }
  return names;
};

/**
 * Bun's metafile names an output from the output folder (`./main-1x2y3z4w.js`): here, from the working
 * directory. It leaves the source maps out, which are files of the build like the others.
 */
const toMetafile = (
  { metafile, outputs }: import('bun').BuildOutput,
  outdir: string | undefined,
  names: ReadonlyMap<string, string>,
): Metafile => {
  const output = (file: string): string => {
    const named = names.get(inOutdir(outdir, file));
    return outdir ? fromWorkingDir(named ?? path.resolve(outdir, file)) : (named ?? file);
  };
  const maps = outputs.filter((file) => file.kind === 'sourcemap');
  return {
    inputs: metafile!.inputs,
    outputs: Object.fromEntries([
      ...Object.entries(metafile!.outputs).map(([file, info]) => [
        output(file),
        {
          ...info,
          imports: info.imports.map((imported) =>
            (imported as { external?: boolean }).external ? imported : { ...imported, path: output(imported.path) },
          ),
        },
      ]),
      ...maps.map((file) => [output(file.path), { bytes: file.size, inputs: {}, imports: [], exports: [] }]),
    ]),
  };
};

/**
 * The files of a build without the chunks that nothing is left in: Bun writes one for a module that two pages share
 * and whose code went into them or went away, and no file loads it.
 */
const withoutEmptyChunks = (
  { metafile, outputs }: import('bun').BuildOutput,
  outdir: string | undefined,
  written: boolean,
): import('bun').BuildArtifact[] => {
  const files = metafile!.outputs;
  const loaded = new Set(
    Object.values(files).flatMap(({ imports }) => imports.map((imported) => inOutdir(outdir, imported.path))),
  );
  return outputs.filter((file) => {
    const place = inOutdir(outdir, file.path);
    if (file.kind !== 'chunk' || file.size > 0 || loaded.has(place)) return true;
    for (const name of Object.keys(files)) if (inOutdir(outdir, name) === place) delete files[name];
    if (written) fs.rmSync(file.path, { force: true });
    return false;
  });
};

/** A message of Bun's own: an import that does not resolve, a syntax error */
const ofLog = (log: {
  message: string;
  position: { file: string; line: number; column: number; length: number; lineText: string } | null;
}): Message => {
  const at = log.position;
  return {
    text: log.message,
    pluginName: '',
    location: at?.file
      ? { file: at.file, line: at.line, column: Math.max(0, at.column - 1), length: at.length, lineText: at.lineText }
      : null,
    detail: undefined,
  };
};

/**
 * Whether a package that Bun did not find is there after all. For as long as the process runs, Bun's bundler
 * remembers that a package is missing, and where the files of one were: a package that was installed or updated
 * under `thane dev` stays missing. The lookup Bun's runtime has reads the disk again, for the bundler too. It is
 * asked only for a package whose folder is there: one that is not it might install.
 */
const installedSince = (logs: import('bun').BuildOutput['logs']): boolean => {
  let found = false;
  for (const log of logs) {
    if (log.name !== 'ResolveMessage' || !log.position) continue;
    const name = /^(?:@[^/]+\/)?[^./\\][^/]*/.exec(log.specifier)?.[0];
    const from = path.dirname(log.position.file);
    if (!name || !upwards(from).some((folder) => fs.existsSync(path.join(folder, 'node_modules', name)))) continue;
    try {
      Bun.resolveSync(log.specifier, from);
      found = true;
    } catch {
      /* the package is there and has no such file: the build's error stands */
    }
  }
  return found;
};

const SOURCE = /\.(?:[cm]?[jt]sx?|css|json)$/;
/**
 * A file that is no JavaScript, TypeScript, JSON, stylesheet or text. Bun would copy it beside the bundle and give
 * the module that imports it the copy's address: a stylesheet in another language would be a string of no use.
 */
const NO_LOADER = /\.(?!(?:[cm]?[jt]sx?|css|json|txt)$)[^./\\]*$/;
/**
 * How far a file's time may lie before the moment it was written: Linux stamps it with the clock's last tick, which
 * is up to 10 ms ago. It is less than a build waits after a change (REBUILD_DELAY_MS), so the change that started
 * one is not taken for a change made while it ran.
 */
const FILE_TIME_LAG_MS = 20;
/** After a change, the wait for the changes that come with it: an editor writes a file in steps */
const REBUILD_DELAY_MS = 50;
/**
 * How often the files of packages are looked at. They are not watched: Windows does not let a folder that is
 * watched be moved, which is how an install replaces a package.
 */
const PACKAGES_MS = 1000;

/** What an install writes last: the lockfiles of Bun, npm, pnpm and Yarn, and npm's own in the folder of packages */
const LOCKFILES = [
  'bun.lock',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  path.join('node_modules', '.package-lock.json'),
];

export const createBundler = (options: BundleOptions): Bundler => {
  const hooks = setUp(options.plugins ?? []);
  /** The files the last build wrote */
  let written = new Set<string>();

  // An entry gets its hash here (nameEntries), but for two entries of one name, which Bun tells apart by it
  const names = options.entryPoints.map((entryPoint) => path.parse(entryPoint).name);
  const hashed = options.hashEntryNames !== false;
  /** Whether Bun writes the hash into the names of the entries */
  let hashedByBun = hashed && new Set(names).size < names.length;

  const run = async (write: boolean, given: Given): Promise<import('bun').BuildOutput> => {
    const define = typeof options.define === 'function' ? await options.define() : options.define;
    const entry = `[name]${hashed ? '-' : ''}${hashedByBun ? '[hash]' : ''}.[ext]`;
    return Bun.build({
      entrypoints: options.entryPoints.map((entryPoint) => path.resolve(entryPoint)),
      ...(options.files && { files: options.files }),
      ...(write && options.outdir && { outdir: options.outdir }),
      target: 'browser',
      format: options.format ?? 'esm',
      splitting: options.splitting ?? false,
      // A page's preloads are written into its HTML (module-preloads.ts). Bun's own way adds them as the page
      // runs, with a helper in every bundle that is split
      modulePreload: false,
      // `restructure` is what turns statements into expressions and shortens branches and loops
      minify: options.minify ? { whitespace: true, syntax: true, identifiers: true, restructure: true } : false,
      sourcemap: options.sourcemap ? 'linked' : 'none',
      // A chunk is named after its entry, so only its hash tells two chunks apart
      naming: { entry, chunk: '[name]-[hash].[ext]' },
      legalComments: options.legalComments ?? 'none',
      ...(define && { define }),
      ...(options.drop && { drop: options.drop }),
      metafile: true,
      throw: false,
      plugins: [asBunPlugin(hooks, given)],
    });
  };

  const rebuild = async (): Promise<BuildResult> => {
    const errors: Message[] = [];
    await Promise.all(
      hooks.starts.map(async ({ plugin, run: start }) => {
        try {
          const result = await start();
          for (const error of result?.errors ?? []) errors.push(toMessage(error, plugin));
        } catch (error) {
          errors.push(thrownMessage(error, plugin));
        }
      }),
    );

    // A build that has failed already still reads every file, for what the plugins say of each, and writes none
    const write = errors.length === 0 && options.outdir !== undefined;
    const given: Given = { errors: new Map(), loads: new Map() };
    let output = await run(write, given);
    if (!output.success && installedSince(output.logs)) output = await run(write, given);
    // The name of an entry that a page loads is in the page: Bun writes both, for this build and the ones after it
    if (output.success && hashed && !hashedByBun && loadsAnEntry(output, options.outdir)) {
      hashedByBun = true;
      if (write) for (const file of output.outputs) written.add(path.resolve(file.path));
      output = await run(write, given);
    }

    const bundlers: Message[] = [];
    for (const log of output.logs) {
      if (log.level !== 'error') continue;
      const own = given.errors.get(errorKey(log.message, log.position?.file))?.shift();
      if (own) errors.push(own);
      else bundlers.push(ofLog(log));
    }
    for (const left of given.errors.values()) errors.push(...left);
    // Bun reads the files side by side, and gives its errors as it meets them. What it says of a file twice is one
    // error, where the file has it first: a development build imports a component file's modules once more
    const place = ({ location }: Message): string => location?.file ?? '';
    const told = new Set<string>();
    for (const message of bundlers.sort(
      (a, b) =>
        (place(a) < place(b) ? -1 : place(a) > place(b) ? 1 : 0) ||
        (a.location?.line ?? 0) - (b.location?.line ?? 0) ||
        (a.location?.column ?? 0) - (b.location?.column ?? 0),
    )) {
      const key = errorKey(message.text, message.location?.file);
      if (!message.location || !told.has(key)) errors.push(message);
      told.add(key);
    }

    const result: BuildResult = { errors, outputFiles: [] };
    if (output.success && errors.length === 0) {
      const outdir = write ? options.outdir : undefined;
      const renamed = hashed && !hashedByBun ? await nameEntries(output, outdir, write) : new Map<string, string>();
      const nameOf = (file: string): string => renamed.get(inOutdir(outdir, file)) ?? file;
      const files = withoutEmptyChunks(output, outdir, write);
      if (output.metafile) result.metafile = toMetafile(output, outdir, renamed);
      if (write) {
        // What the build before wrote and this one did not: a chunk whose content, and so its name, changed
        const now = new Set(files.map((file) => path.resolve(nameOf(file.path))));
        for (const file of written) if (!now.has(file)) fs.rmSync(file, { force: true });
        written = now;
      } else {
        for (const file of files) {
          result.outputFiles.push({ path: nameOf(file.path), text: await file.text() });
        }
      }
    }

    for (const { plugin, run: end } of hooks.ends) {
      try {
        await end(result);
      } catch (error) {
        result.errors.push(thrownMessage(error, plugin));
      }
    }
    return result;
  };

  let stopWatching: (() => void) | undefined;
  let running: Promise<unknown> = Promise.resolve();

  /**
   * The folders of the project are watched, each by itself: a folder of packages or of the build's own output
   * is none of them. A change builds again when it is to a file the last build read and the file's content is
   * another: an editor that saves a file as it was, or tells of one save twice, starts nothing. After a build that
   * failed, which says nothing of what it read, any source that changes builds again.
   *
   * What an install changes is looked at every second (PACKAGES_MS): the lockfiles, and the files of packages that
   * the last build read. After a build that failed, which may have looked for a package that is not there, the
   * folders of packages too; after one that did not, what else is written in them (a tool's cache) starts nothing. It
   * builds again when two looks in a row agree, which is when the install has ended.
   */
  const watch = async ({ root, ignored = [] }: WatchOptions): Promise<void> => {
    const skipped = ignored.map((folder) => path.resolve(folder));
    const isSkipped = (file: string): boolean =>
      path
        .relative(root, file)
        .split(path.sep)
        .some((part) => part === 'node_modules' || (part.startsWith('.') && part !== '..')) ||
      skipped.some((folder) => file === folder || file.startsWith(folder + path.sep));
    // Windows names one file in either case
    const keyOf = (file: string): string => (process.platform === 'win32' ? file.toLowerCase() : file);
    const contentOf = (file: string): string | null => {
      try {
        return String(Bun.hash(fs.readFileSync(file)));
      } catch {
        return null;
      }
    };

    const watchers = new Map<string, fs.FSWatcher>();
    /** Each file the last build read, with its content then; and the folders they are in, as the build named them */
    let inputs = new Map<string, string | null>();
    let inputFolders = new Set<string>();
    let failed = false;
    const lockfiles = upwards(root).flatMap((folder) => LOCKFILES.map((name) => path.join(folder, name)));
    const packageFolders = upwards(root).map((folder) => path.join(folder, 'node_modules'));
    let packageFiles: string[] = [];
    /** The state of the packages (`stateOfPackages`) that the last build stands on, and at the last look */
    let builtOn = '';
    let seen = '';
    let packagesTimer: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let building = false;
    let again = false;
    let stopped = false;

    /** Each file's time and size, none for one that is not there */
    const statsOf = (files: readonly string[]): Promise<({ mtimeMs: number; size: number } | undefined)[]> =>
      Promise.all(files.map((file) => fs.promises.stat(file).catch(() => undefined)));
    const stateOf = (stats: Awaited<ReturnType<typeof statsOf>>): string =>
      stats.map((stat) => (stat ? `${stat.mtimeMs}/${stat.size}` : '')).join();
    const stateOfInstalls = async (): Promise<{ lockfiles: string; folders: string }> => ({
      lockfiles: stateOf(await statsOf(lockfiles)),
      folders: stateOf(await statsOf(packageFolders)),
    });
    const stateOfPackages = (
      installs: Awaited<ReturnType<typeof stateOfInstalls>>,
      files: Awaited<ReturnType<typeof statsOf>>,
    ): string => [installs.lockfiles, failed ? installs.folders : '', stateOf(files)].join('|');
    const lookAtPackages = async (): Promise<void> => {
      if (!building) {
        const now = stateOfPackages(await stateOfInstalls(), await statsOf(packageFiles));
        if (now === seen && now !== builtOn && !building) {
          builtOn = now;
          schedule();
        }
        seen = now;
      }
      if (!stopped) packagesTimer = setTimeout(lookAtPackages, PACKAGES_MS);
    };

    /** `lag` is none for the first build, which waits for nothing: a file may have been written just before it */
    const build = async (lag = FILE_TIME_LAG_MS): Promise<void> => {
      building = true;
      let late = false;
      do {
        again = false;
        const started = Date.now() - lag;
        // Before the build: what an install writes while it runs is not what it stands on
        const installs = await stateOfInstalls();
        const result = await rebuild();
        failed = result.errors.length > 0;
        let written = false;
        if (result.metafile) {
          inputs = new Map();
          inputFolders = new Set();
          packageFiles = [];
          for (const input of Object.keys(result.metafile.inputs)) {
            const file = path.resolve(input);
            if (file.split(path.sep).includes('node_modules')) {
              packageFiles.push(file);
              continue;
            }
            inputs.set(keyOf(file), contentOf(file));
            inputFolders.add(path.dirname(file));
            // In whole milliseconds, as `started` is
            written ||= Math.floor(fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) > started;
          }
        }
        // What is written later than this look, the next one at the packages sees
        const packages = await statsOf(packageFiles);
        builtOn = stateOfPackages(installs, packages);
        written ||= packages.some((stat) => stat && Math.floor(stat.mtimeMs) > started);
        // A file written while the build ran may have been read as it was before: one more build, and no
        // third for a file that is written by every build
        if (written && !late) again = true;
        late = written;
        if (!stopped) follow();
      } while (again && !stopped);
      building = false;
    };

    const schedule = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // A build that is running builds once more when it ends
        if (building) again = true;
        else running = build();
      }, REBUILD_DELAY_MS);
    };

    const changed = (folder: string, name: string | null): void => {
      if (stopped) return;
      if (name === null) {
        if (failed || [...inputs].some(([file, content]) => contentOf(file) !== content)) schedule();
        return;
      }
      const file = path.join(folder, name);
      if (inputs.has(keyOf(file))) {
        if (contentOf(file) !== inputs.get(keyOf(file))) schedule();
        return;
      }
      if (isSkipped(file)) return;
      const isFolder = fs.statSync(file, { throwIfNoEntry: false })?.isDirectory() ?? false;
      if (isFolder) follow();
      if (failed && (isFolder || SOURCE.test(name))) schedule();
    };

    /** Watches every folder of the project and of the inputs outside it, and lets go of the ones that are gone */
    const follow = (): void => {
      const wanted = new Set<string>();
      const walk = (folder: string): void => {
        if (wanted.has(folder)) return;
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(folder, { withFileTypes: true });
        } catch {
          return;
        }
        wanted.add(folder);
        for (const entry of entries) {
          const child = path.join(folder, entry.name);
          if (entry.isDirectory() && !isSkipped(child)) walk(child);
        }
      };
      walk(root);
      for (const folder of inputFolders) wanted.add(folder);
      for (const [folder, watcher] of watchers) {
        if (wanted.has(folder)) continue;
        watcher.close();
        watchers.delete(folder);
      }
      for (const folder of wanted) {
        if (watchers.has(folder)) continue;
        try {
          const watcher = fs.watch(folder, (_event, name) => changed(folder, name));
          // A folder that was removed: its parent's watcher tells of it
          watcher.on('error', () => {
            watcher.close();
            watchers.delete(folder);
          });
          watchers.set(folder, watcher);
        } catch {
          /* removed since it was listed */
        }
      }
    };

    stopWatching = () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(packagesTimer);
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
    };
    running = build(0);
    await running;
    void lookAtPackages();
  };

  return {
    rebuild,
    watch,
    dispose: async () => {
      stopWatching?.();
      await running.catch(() => undefined);
      for (const dispose of hooks.disposes) dispose();
    },
  };
};

/** One build. It rejects with a `BundleFailure` when the build has an error. */
export const bundle = async (options: BundleOptions): Promise<BuildResult> => {
  const bundler = createBundler(options);
  try {
    const result = await bundler.rebuild();
    if (result.errors.length > 0) throw new BundleFailure(result.errors);
    return result;
  } finally {
    await bundler.dispose();
  }
};

/** The oldest browsers Thane names: the first with native CSS nesting, which a component's stylesheet may use */
const BROWSERS = ['chrome120', 'firefox117', 'safari17.2', 'edge120'];

/**
 * A stylesheet's file, minified for those browsers. What it imports and the addresses in it stay as written.
 * Rejects for a stylesheet the bundler does not read.
 */
export const minifyStylesheet = async (file: string): Promise<string> => {
  const output = await Bun.build({
    entrypoints: [path.resolve(file)],
    minify: true,
    external: ['*'],
    cssTarget: BROWSERS,
    throw: false,
  });
  const sheet = output.outputs[0];
  if (!output.success || !sheet) throw new Error(output.logs.map((log) => log.message).join('\n'));
  return (await sheet.text()).trim();
};

/**
 * Errors as text, for the ones nothing has printed: where and what on the first line, in the layout of every
 * diagnostic, then the line of the source with the place marked.
 *
 *     src/main.ts:3:8 - error BUILD: Could not resolve: "./missing.css"
 *       3 | import './missing.css';
 *         |        ~~~~~~~~~~~~~~~
 */
export const formatMessages = (
  messages: readonly Message[],
  options: { color: boolean; displayPath: (file: string) => string },
): string[] =>
  messages.map(({ text, location }) => {
    const red = options.color ? '\x1b[31m' : '';
    const reset = options.color ? '\x1b[0m' : '';
    if (!location) return `${red}error${reset} BUILD: ${text}`;
    const file = options.displayPath(location.file);
    if (location.line <= 0) return `${file} - ${red}error${reset} BUILD: ${text}`;
    const first = `${file}:${location.line}:${location.column + 1} - ${red}error${reset} BUILD: ${text}`;
    if (!location.lineText) return first;
    const gutter = `  ${location.line} | `;
    const mark = ' '.repeat(location.column) + '~'.repeat(Math.max(1, location.length));
    return `${first}\n${gutter}${location.lineText}\n${' '.repeat(gutter.length - 2)}| ${mark}`;
  });
