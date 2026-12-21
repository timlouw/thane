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
  notes?: { text: string }[];
  /** Kept with the message, for whoever reads the failed build's errors */
  detail?: unknown;
}

/** An error of a build */
export interface Message {
  text: string;
  /** The plugin it came from, and '' for an error of the bundler's own */
  pluginName: string;
  location: MessageLocation | null;
  notes: { text: string }[];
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
  platform?: 'browser' | 'node';
  splitting?: boolean;
  minify?: boolean;
  sourcemap?: boolean;
  /** The entry files carry the hash of their content in their names (default: true). A chunk always does. */
  hashEntryNames?: boolean;
  /** The file name of the entry, extension included, in place of its own name */
  entryName?: string;
  legalComments?: 'none' | 'inline' | 'eof' | 'linked' | 'external';
  define?: Record<string, string>;
  drop?: string[];
  external?: string[];
  footer?: string;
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
  notes: partial.notes ?? [],
  detail: partial.detail,
});

/** What a callback threw, as an error of the build: the thrown value is its `detail` */
const thrownMessage = (error: unknown, pluginName: string, file?: string): Message =>
  toMessage(
    { text: error instanceof Error ? error.message : String(error), detail: error, location: file ? { file } : null },
    pluginName,
  );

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

/**
 * The hooks as one plugin of Bun's. An error a callback returns or throws goes to Bun without what Bun does not
 * carry, and is kept in `given` under its text and file.
 */
const asBunPlugin = (hooks: Hooks, given: Map<string, Message[]>): import('bun').BunPlugin => ({
  name: 'thane',
  setup(build) {
    const give = (message: Message): import('bun').PluginMessage => {
      const key = errorKey(message.text, message.location?.file);
      given.set(key, [...(given.get(key) ?? []), message]);
      const at = message.location;
      return {
        text: message.text,
        location: at && {
          file: at.file,
          ...(at.line > 0 && { line: at.line, column: at.column, length: at.length, lineText: at.lineText }),
        },
      };
    };
    for (const { plugin, filter, run } of hooks.loads) {
      build.onLoad({ filter }, async (args) => {
        try {
          const result = await run({ path: args.path, namespace: args.namespace });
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
      });
    }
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
  },
});

const fromWorkingDir = (file: string): string => path.relative(process.cwd(), file).replaceAll('\\', '/');

/**
 * Bun's metafile names an output from the output folder (`./main-1x2y3z4w.js`): here, from the working
 * directory. It leaves the source maps out, which are files of the build like the others.
 */
const toMetafile = ({ metafile, outputs }: import('bun').BuildOutput, outdir: string | undefined): Metafile => {
  const output = (file: string): string => (outdir ? fromWorkingDir(path.resolve(outdir, file)) : file);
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
    notes: [],
    detail: undefined,
  };
};

const SOURCE = /\.(?:[cm]?[jt]sx?|css|json)$/;
/**
 * A file that is no JavaScript, TypeScript, JSON, stylesheet or text. Bun would copy it beside the bundle and give
 * the module that imports it the copy's address: a stylesheet in another language would be a string of no use.
 */
const NO_LOADER = /\.(?!(?:[cm]?[jt]sx?|css|json|txt)$)[^./\\]*$/;
/** After a change, the wait for the changes that come with it: an editor writes a file in steps */
const REBUILD_DELAY_MS = 50;

export const createBundler = (options: BundleOptions): Bundler => {
  const hooks = setUp(options.plugins ?? []);
  /** The files the last build wrote */
  let written = new Set<string>();

  const run = async (write: boolean, given: Map<string, Message[]>): Promise<import('bun').BuildOutput> => {
    const entry = options.entryName ?? `[name]${options.hashEntryNames === false ? '' : '-[hash]'}.[ext]`;
    return Bun.build({
      entrypoints: options.entryPoints.map((entryPoint) => path.resolve(entryPoint)),
      ...(options.files && { files: options.files }),
      ...(write && options.outdir && { outdir: options.outdir }),
      target: options.platform ?? 'browser',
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
      ...(options.define && { define: options.define }),
      ...(options.drop && { drop: options.drop }),
      ...(options.external && { external: options.external }),
      ...(options.footer && { footer: options.footer }),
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
    const given = new Map<string, Message[]>();
    const output = await run(write, given);
    for (const log of output.logs) {
      if (log.level !== 'error') continue;
      const own = given.get(errorKey(log.message, log.position?.file));
      errors.push(own?.shift() ?? ofLog(log));
    }
    for (const left of given.values()) errors.push(...left);

    const result: BuildResult = { errors, outputFiles: [] };
    if (output.success && errors.length === 0) {
      if (output.metafile) result.metafile = toMetafile(output, options.outdir);
      if (write) {
        // What the build before wrote and this one did not: a chunk whose content, and so its name, changed
        const now = new Set(output.outputs.map((file) => path.resolve(file.path)));
        for (const file of written) if (!now.has(file)) fs.rmSync(file, { force: true });
        written = now;
      } else {
        for (const file of output.outputs) result.outputFiles.push({ path: file.path, text: await file.text() });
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    let building = false;
    let again = false;
    let stopped = false;

    const build = async (): Promise<void> => {
      building = true;
      let late = false;
      do {
        again = false;
        const started = Date.now();
        const result = await rebuild();
        failed = result.errors.length > 0;
        let written = false;
        if (result.metafile) {
          inputs = new Map();
          inputFolders = new Set();
          for (const input of Object.keys(result.metafile.inputs)) {
            const file = path.resolve(input);
            if (file.split(path.sep).includes('node_modules')) continue;
            inputs.set(keyOf(file), contentOf(file));
            inputFolders.add(path.dirname(file));
            // In whole milliseconds, as `started` is: a file written just before the build began is not one
            written ||= Math.floor(fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) > started;
          }
        }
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
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
    };
    running = build();
    await running;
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
