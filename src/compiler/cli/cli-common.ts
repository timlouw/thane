import { existsSync } from 'node:fs';
import { basename, dirname, isAbsolute, resolve } from 'node:path';
import ts from 'typescript';
import type { CLIOptions, BuildConfig, ThaneBuildOptions, ThaneConfigFile } from './types.js';
import { runBuild } from './build.js';
import { formatCheck, runCheck } from './check.js';
import { ErrorCode, ReportedFailure } from '../errors.js';
import { allRules } from '../plugins/thane-linter/rules/index.js';
import { syncProjectTypes } from '../plugins/router-typegen/router-typegen.js';
import { logger } from '../utils/index.js';
import { closestName } from '../utils/closest-name.js';
import { bunProblem, bunVersion, thaneVersion } from './own-package.js';
import { generateComponent, initProject } from './scaffold.js';

/** The commands that build or check, which thane.config.json's `commands` can set options for */
const BUILD_COMMANDS = new Set(['build', 'dev', 'serve', 'types', 'check']);
const COMMANDS = new Set([...BUILD_COMMANDS, 'init', 'generate']);

const DEFAULT_OPTIONS: CLIOptions = {
  command: 'build',
  prod: false,
  gzip: false,
  serve: false,
  logLevel: 'normal',
};

type OptionValue = CLIOptions[keyof CLIOptions];

interface OptionSpec {
  key: keyof CLIOptions;
  /** Flags that store a fixed value. With a config file, the flags present apply in this order. */
  set?: Record<string, OptionValue>;
  /** A flag that takes the next argument, stored through `parse` (default: as given). */
  flag?: string;
  /** Parses the argument; its fallback is the value of a bare flag. */
  parse?: (value: string | undefined) => OptionValue;
  /** Also read from config files (top level and per command). */
  config?: true;
}

const parsePort = (value: string): number => {
  if (!/^\d+$/.test(value)) throw new Error(`Invalid --port value '${value}': expected a number, e.g. --port 4200.`);
  return Number(value);
};

/** A name or an address, and nothing a shell, a URL or a header reads as more than that */
const checkHost = (host: string): string => {
  if (!/^[\w.:-]+$|^\[[\da-fA-F:.]+\]$/.test(host))
    throw new Error(`Invalid host '${host}': expected a host name or an IP address, e.g. --host 0.0.0.0.`);
  return host;
};

const toggle = (key: keyof CLIOptions, name: string): OptionSpec => ({
  key,
  set: { [`--${name}`]: true, [`--no-${name}`]: false },
  config: true,
});

/** Every CLI option and config key, in config order. */
const OPTIONS: OptionSpec[] = [
  { key: 'prod', set: { '--prod': true, '-p': true }, config: true },
  { key: 'gzip', set: { '--gzip': true }, config: true },
  { key: 'prerender', set: { '--prerender': true }, config: true },
  { key: 'entry', flag: '--entry', config: true },
  { key: 'outDir', flag: '--out', config: true },
  { key: 'assetsDir', flag: '--assets', config: true },
  { key: 'publicDir', flag: '--public', config: true },
  { key: 'html', flag: '--html', config: true },
  { key: 'logLevel', set: { '--verbose': 'verbose', '-V': 'verbose', '--quiet': 'silent', '-q': 'silent' } },
  { key: 'configPath', flag: '--config' },
  toggle('dropConsole', 'drop-console'),
  toggle('dropDebugger', 'drop-debugger'),
  toggle('sourcemap', 'sourcemap'),
  toggle('strictTypeCheck', 'strict-type-check'),
  { key: 'port', flag: '--port', parse: (v) => (v ? parsePort(v) : 4200), config: true },
  toggle('open', 'open'),
  { key: 'host', flag: '--host', parse: (v) => v || '0.0.0.0', config: true },
  { key: 'base', flag: '--base', parse: (v) => v || '/', config: true },
  toggle('hashFileNames', 'hash-file-names'),
  { key: 'define', config: true },
  { key: 'envPrefix', flag: '--env-prefix', parse: (v) => v || 'THANE_', config: true },
  toggle('emptyOutDir', 'empty-out-dir'),
  toggle('splitting', 'splitting'),
  { key: 'legalComments', flag: '--legal-comments', parse: (v) => v || 'none', config: true },
  toggle('analyze', 'analyze'),
  { key: 'lint', config: true },
  { key: 'json', set: { '--json': true } },
  { key: 'exitRequested', set: { '--help': 'help', '-h': 'help', '--version': 'version', '-v': 'version' } },
];

/** Each flag with the option it sets, and either its fixed value or its argument parser. */
const FLAGS = new Map<string, { key: keyof CLIOptions; value?: OptionValue; parse?: OptionSpec['parse'] }>();
for (const { key, set = {}, flag, parse } of OPTIONS) {
  for (const [name, value] of Object.entries(set)) FLAGS.set(name, { key, value });
  if (flag) FLAGS.set(flag, { key, parse: parse ?? ((v) => v) });
}
const VALUE_FLAGS = new Set(OPTIONS.flatMap(({ flag }) => (flag ? [flag] : [])));
const CONFIG_KEYS = OPTIONS.filter((o) => o.config).map((o) => o.key as keyof ThaneBuildOptions);

/**
 * `--target` named the browsers the bundler rewrote newer JavaScript for. The bundler rewrites none now, and a
 * build that went on without the option would be one for other browsers than its author asked for.
 */
const TARGET_IS_GONE =
  'There is no target option any more: the build keeps the JavaScript an app is written in, for the browsers of ' +
  'today (Chrome 120, Firefox 117, Safari 17.2, Edge 120 and later), and rewrites none of it for older ones. ' +
  'Take the option out.';

const setOption = (options: Partial<CLIOptions>, key: keyof CLIOptions, value: unknown): void => {
  (options as Record<string, unknown>)[key] = value;
};

const toAbsoluteIfRelative = (value: string, baseDir: string): string =>
  isAbsolute(value) ? value : resolve(baseDir, value);

const getPositionalCommand = (args: string[], flagsWithValue: Set<string>): CLIOptions['command'] | null => {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg) continue;
    if (flagsWithValue.has(arg)) {
      i++; // skip the value
      continue;
    }
    if (!arg.startsWith('-') && COMMANDS.has(arg)) {
      return arg as CLIOptions['command'];
    }
  }
  return null;
};

const applyCommandModeDefaults = (options: CLIOptions): CLIOptions => {
  if (options.command === 'dev') {
    return { ...options, serve: true, prod: false };
  }
  if (options.command === 'serve') {
    return { ...options, serve: true };
  }
  return options;
};

const coerceConfigToCLIOptions = (cfg: ThaneBuildOptions | undefined): Partial<CLIOptions> => {
  const options: Partial<CLIOptions> = {};
  if (!cfg) return options;
  for (const key of CONFIG_KEYS) if (cfg[key] != null) setOption(options, key, cfg[key]);
  return options;
};

const absolutizeConfigPaths = (opts: Partial<CLIOptions>, baseDir: string): Partial<CLIOptions> => {
  return {
    ...opts,
    ...(opts.entry ? { entry: toAbsoluteIfRelative(opts.entry, baseDir) } : {}),
    ...(opts.outDir ? { outDir: toAbsoluteIfRelative(opts.outDir, baseDir) } : {}),
    ...(opts.assetsDir ? { assetsDir: toAbsoluteIfRelative(opts.assetsDir, baseDir) } : {}),
    ...(opts.publicDir ? { publicDir: toAbsoluteIfRelative(opts.publicDir, baseDir) } : {}),
    ...(opts.html ? { html: toAbsoluteIfRelative(opts.html, baseDir) } : {}),
  };
};

const loadConfigFile = (configPath?: string): { path: string; config: ThaneConfigFile } | null => {
  const cwd = process.cwd();
  const resolvedPath = configPath
    ? toAbsoluteIfRelative(configPath, cwd)
    : [resolve(cwd, 'thane.config.json'), resolve(cwd, 'thane.config.jsonc')].find((p) => existsSync(p));

  if (!resolvedPath || !existsSync(resolvedPath)) {
    return null;
  }

  // With backslashes in the path, TypeScript fails an assertion on Windows when the JSON does not parse
  const read = ts.readConfigFile(resolvedPath.replaceAll('\\', '/'), ts.sys.readFile);
  if (read.error) {
    const message = ts.flattenDiagnosticMessageText(read.error.messageText, '\n');
    throw new Error(`Invalid config file at ${resolvedPath}: ${message}`);
  }

  const value = read.config;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Invalid config file at ${resolvedPath}: expected a JSON object.`);
  }

  return { path: resolvedPath, config: value as ThaneConfigFile };
};

const LINT_SEVERITIES: ReadonlySet<string> = new Set(['off', 'warning', 'error']);

/**
 * The codes `lint` sets: each lint rule's, and THANE419, which the type check reports. The severity of any other
 * code is read by nothing: the compiler's own errors stay errors.
 */
const LINT_CODES: readonly string[] = [
  ...new Set([...allRules.map((rule) => rule.meta.code), ErrorCode.NO_WRITE_TO_COMPUTED]),
].sort();

/** The codes as a sentence reads them: `THANE400, THANE403 to THANE405, … and THANE427 to THANE435` */
const codeList = (codes: readonly string[]): string => {
  const runs: string[][] = [];
  for (const code of codes) {
    const run = runs.at(-1);
    if (run && Number(code.slice(5)) === Number(run.at(-1)!.slice(5)) + 1) run.push(code);
    else runs.push([code]);
  }
  const parts = runs.map((run) => (run.length > 2 ? `${run[0]} to ${run.at(-1)}` : run.join(', ')));
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join('');
};

/** What a config file says when its `lint` names a code that `lint` does not set */
const lintCodeError = (code: string, file: string, where: string): string =>
  `Invalid config file at ${file}: '${code}' in 'lint'${where} is not a code that lint sets. ` +
  `It sets ${codeList(LINT_CODES)}.`;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Warn about what a config file holds that nothing reads: a misspelled key (`outdir`), an unknown
 * command in `commands`, or a section that is not an object. Each would otherwise be ignored silently.
 * A code in `lint` that `lint` does not set stops the command: its author meant a rule to change.
 */
const warnAboutUnreadConfig = (config: Record<string, unknown>, file: string): void => {
  const name = basename(file);
  const warn = (what: string, near?: string) =>
    console.warn(`Warning: ${what} in ${name} is ignored${near ? `; did you mean '${near}'?` : '.'}`);
  const checkKeys = (section: Record<string, unknown>, where: string) => {
    for (const key of Object.keys(section)) {
      if (key === 'target') throw new Error(`'target'${where} in ${name}: ${TARGET_IS_GONE}`);
      if (!CONFIG_KEYS.includes(key as keyof ThaneBuildOptions)) {
        warn(`Unknown key '${key}'${where}`, closestName(key, CONFIG_KEYS));
      }
    }
  };
  /** `lint`: an object of the codes it sets, each "off", "warning" or "error" */
  const checkLint = (lint: unknown, where: string) => {
    if (lint == null) return;
    if (!isPlainObject(lint)) return warn(`'lint'${where}, which is not an object of codes,`);
    for (const [code, severity] of Object.entries(lint)) {
      if (!LINT_CODES.includes(code)) throw new Error(lintCodeError(code, file, where));
      if (!LINT_SEVERITIES.has(severity as string)) {
        warn(
          `The severity ${JSON.stringify(severity)} of '${code}' in 'lint'${where} (use "off", "warning" or "error")`,
        );
      }
    }
  };
  const { commands, $schema: _schema, ...topLevel } = config;
  checkKeys(topLevel, '');
  checkLint(topLevel['lint'], '');
  if (commands == null) return;
  if (!isPlainObject(commands)) return warn("'commands', which is not an object of command names,");
  for (const [command, section] of Object.entries(commands)) {
    if (!BUILD_COMMANDS.has(command))
      warn(`Unknown command '${command}' in 'commands'`, closestName(command, BUILD_COMMANDS));
    else if (section == null) continue;
    else if (!isPlainObject(section)) warn(`'commands.${command}', which is not an object,`);
    else {
      checkKeys(section, ` in 'commands.${command}'`);
      checkLint(section['lint'], ` in 'commands.${command}'`);
    }
  }
};

const mergeCLIAndConfig = (args: string[], parsedCLI: CLIOptions): CLIOptions => {
  const loaded = loadConfigFile(parsedCLI.configPath);
  if (!loaded) {
    return applyCommandModeDefaults(parsedCLI);
  }
  warnAboutUnreadConfig(loaded.config as Record<string, unknown>, loaded.path);

  const cfgDir = dirname(loaded.path);
  const topLevel = absolutizeConfigPaths(coerceConfigToCLIOptions(loaded.config), cfgDir);
  const perCommand = absolutizeConfigPaths(
    coerceConfigToCLIOptions(
      parsedCLI.command === 'init' || parsedCLI.command === 'generate'
        ? undefined
        : loaded.config.commands?.[parsedCLI.command],
    ),
    cfgDir,
  );

  let merged: CLIOptions = {
    ...DEFAULT_OPTIONS,
    ...topLevel,
    ...perCommand,
    command: parsedCLI.command,
    configPath: loaded.path,
    emptyOutside: parsedCLI.emptyOutside,
  };

  // CLI overrides config (Angular/React-style precedence). A value flag overrides with the value
  // parseArgs gave it (a bare flag's default too) unless that is empty.
  for (const { key, set = {}, flag } of OPTIONS) {
    for (const [name, value] of Object.entries(set)) if (args.includes(name)) setOption(merged, key, value);
    const value = parsedCLI[key];
    if (flag && args.includes(flag) && value != null && value !== '') {
      setOption(merged, key, key === 'configPath' ? toAbsoluteIfRelative(value as string, process.cwd()) : value);
    }
  }

  return applyCommandModeDefaults(merged);
};

export function parseArgs(args: string[]): CLIOptions {
  const options: CLIOptions = { ...DEFAULT_OPTIONS };

  const commandArg = getPositionalCommand(args, VALUE_FLAGS);
  if (commandArg) {
    options.command = commandArg;
  }

  // The command's own position: the words after init and generate are theirs
  const commandAt = commandArg ? args.indexOf(commandArg) : -1;
  const takesWords = options.command === 'init' || options.command === 'generate';
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    const flag = FLAGS.get(arg);
    if (flag?.parse) {
      // A value flag takes the next argument unless there is none or it is a flag: then it is bare
      const next = args[i + 1];
      setOption(options, flag.key, flag.parse(next === undefined || next.startsWith('-') ? undefined : args[++i]));
    } else if (flag) {
      setOption(options, flag.key, flag.value);
    } else if (arg === '--target') {
      throw new Error(`--target: ${TARGET_IS_GONE}`);
    } else if (arg.startsWith('--') || (arg.startsWith('-') && arg.length === 2)) {
      console.warn(`Warning: Unknown flag '${arg}'. Run 'thane --help' to see available options.`);
    } else if (takesWords && i > commandAt && arg !== '' && !arg.startsWith('-')) {
      (options.positionals ??= []).push(arg);
    } else if (arg !== '' && !arg.startsWith('-') && !COMMANDS.has(arg)) {
      console.warn(`Warning: Unknown command '${arg}'. Run 'thane --help' to see available commands.`);
    }
  }

  // Said on the command line, which a config file cannot do: see cli/out-dir.ts
  if (args.includes('--empty-out-dir')) options.emptyOutside = true;

  return applyCommandModeDefaults(options);
}

export function printHelp(): void {
  console.log(`
Thane CLI - Component Framework Build Tool

Usage:
  thane <command> [options]

Commands:
  build       Build the application
  dev         Start development server with watch mode
  serve       Build and serve the application
  types       Generate hidden .thane types without building
  check       Report every type error, lint error and template error, without building
  init [dir]  Create a new project in dir (default: the current directory)
  generate component <name>
              Create name/name.component.ts and .css (<folder>/<name> puts it in folder)

Options:
  --prod, -p          Production build (default: development)
  --gzip              Write a .gz and a .br file beside each output file
  --prerender         With --prod: write each page with the content the app shows on it
  --entry <path>      Custom entry point (default: ./src/main.ts)
  --out <dir>         Output directory (default: ./dist)
  --assets <dir>      Assets directory (default: ./src/assets)
  --public <dir>      Folder copied to the root of the output (default: ./public)
  --html <path>       Root HTML file (default: ./index.html)
  --config <path>     Path to thane config file (default: ./thane.config.json or .jsonc)
  --drop-console      Strip console.* calls from the bundle (default: on in prod)
  --no-drop-console   Keep console.* calls in the bundle (even in prod)
  --drop-debugger     Strip debugger statements (default: on in prod)
  --no-drop-debugger  Keep debugger statements (even in prod)
  --sourcemap         Generate source maps (default: on in dev)
  --no-sourcemap      Disable source maps (even in dev)
  --strict-type-check Fail the build on a TypeScript type error (default: on)
  --no-strict-type-check  Print type errors as warnings, and build anyway
  --port <number>     Dev server port (default: 4200)
  --open              Auto-open browser on dev server start
  --no-open           Do not auto-open browser
  --host <addr>       Dev server host address (default: localhost; use 0.0.0.0 for LAN)
  --base <path>       Public base path for deployed assets (default: /)
  --hash-file-names   Name each entry file by the hash of its content (default: on)
  --no-hash-file-names  Name an entry file main.js; a chunk split off it keeps its hash
  --env-prefix <pre>  Only env vars with this prefix are injected as defines (default: THANE_)
  --empty-out-dir     Clear output directory before building (default: on; one outside the
                      project is cleared only when this flag is given)
  --no-empty-out-dir  Keep existing output directory contents
  --splitting         Enable code splitting (default: on)
  --no-splitting      Disable code splitting (single bundle)
  --legal-comments <mode>  Handle license comments: none, eof, linked, external (default: none)
  --analyze           Write the bundler's metafile to .thane/metafile.json for bundle analysis
  --no-analyze        Do not write metafile (default)
  --json              check: print each diagnostic as one JSON object on a line
  --verbose, -V       Verbose output (show debug info)
  --quiet, -q         Suppress all non-error output
  --help, -h          Show this help message
  --version, -v       Show version number

Examples:
  thane dev                    Start dev server
  thane build --prod           Production build
  thane serve --prod --gzip    Production build with gzip and server
  thane types                  Generate hidden project types only
  thane check                  Check types, lint rules and templates; exits with 1 on an error
  thane check --json           The same, one JSON object for each diagnostic
  thane build --verbose        Build with detailed logging
  thane init my-app            Create a project in ./my-app
  thane generate component ui/user-card
                               Create ui/user-card/user-card.component.ts and .css
`);
}

export function printVersion(): void {
  console.log(`thane v${thaneVersion()} (for Bun ${bunVersion()})`);
}

/** A base path: `/`, `/app/` or an http(s) address, with no character that would end the attribute it is written into */
const BASE_PATH = /^(\/|https?:\/\/)[^\s"'<>`]*$/;

/** What `thane build --prerender` and `thane serve --prerender` say without `--prod`: the build would write no page with content */
export const PRERENDER_NEEDS_PROD =
  '--prerender is for a production build, which is the one that writes a page for each route. ' +
  'Add --prod: thane build --prod --prerender, or thane serve --prod --prerender.';

export function createBuildConfig(options: CLIOptions): BuildConfig {
  const indexHTMLFileName = 'index.html';
  // `thane dev` is no production build, and leaves a config file's `prerender` aside without a word
  const prodOnly = options.command === 'build' || options.command === 'serve';
  if (options.prerender && !options.prod && prodOnly) throw new Error(PRERENDER_NEEDS_PROD);

  const distDir = options.outDir ?? './dist';
  const assetsInputDir = options.assetsDir ?? './src/assets';
  const assetsOutputDir = `${distDir}/assets`;
  // ./public by default, unless it is the assets folder, which is copied into assets/ already
  const publicInputDir =
    options.publicDir ?? (resolve(assetsInputDir) === resolve('./public') ? undefined : './public');
  const inputHTMLFilePath = options.html ?? `./${indexHTMLFileName}`;
  const outputHTMLFilePath = `${distDir}/${indexHTMLFileName}`;
  const entryPoints = options.entry ? [options.entry] : ['./src/main.ts'];

  // Collect THANE_* (or custom prefix) env vars as compile-time defines. Every name starts with an empty prefix:
  // the bundle, and any package in it, could then read every variable of the machine that builds
  const envPrefix = options.envPrefix ?? 'THANE_';
  if (typeof envPrefix !== 'string' || envPrefix === '') {
    throw new Error(
      'envPrefix is empty, so every environment variable would be readable by the bundle. ' +
        'Give it the prefix of the variables the app reads, such as THANE_ (the default).',
    );
  }
  const base = options.base ?? '/';
  if (typeof base !== 'string' || !BASE_PATH.test(base)) {
    throw new Error(
      `Invalid base ${JSON.stringify(base)}: it is written into each page as the address of the scripts. ` +
        'Give a path that starts with /, such as /app/, or an http(s) address.',
    );
  }
  const envDefines: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith(envPrefix) && value !== undefined) {
      envDefines[`import.meta.env.${key}`] = JSON.stringify(value);
    }
  }

  return {
    entryPoints,
    outDir: distDir,
    assetsInputDir,
    assetsOutputDir,
    publicInputDir,
    inputHTMLFilePath,
    outputHTMLFilePath,
    isProd: options.prod,
    serve: options.serve,
    useGzip: options.gzip,
    prerender: options.prerender ?? false,
    dropConsole: options.dropConsole ?? options.prod,
    dropDebugger: options.dropDebugger ?? options.prod,
    sourcemap: options.sourcemap ?? !options.prod,
    strictTypeCheck: options.strictTypeCheck ?? true,
    port: options.port ?? 4200,
    open: options.open ?? false,
    host:
      typeof options.host === 'boolean'
        ? options.host
          ? '0.0.0.0'
          : 'localhost'
        : checkHost(options.host ?? 'localhost'),
    base,
    hashFileNames: options.hashFileNames ?? true,
    define: { ...envDefines, ...(options.define ?? {}) },
    envPrefix,
    emptyOutDir: options.emptyOutDir ?? true,
    emptyOutside: options.emptyOutside ?? false,
    splitting: options.splitting ?? true,
    legalComments: options.legalComments ?? 'none',
    analyze: options.analyze ?? false,
    // Only the codes the config sets to a known severity: anything else was warned about
    lint: Object.fromEntries(
      Object.entries(options.lint ?? {}).filter(([, severity]) => LINT_SEVERITIES.has(severity)),
    ) as BuildConfig['lint'],
  };
}

export function resolveCLIOptions(args: string[]): CLIOptions {
  const parsedCLI = parseArgs(args);
  return mergeCLIAndConfig(args, parsedCLI);
}

export async function cliMain(): Promise<void> {
  const args = process.argv.slice(2);
  const cliOptions = resolveCLIOptions(args);

  // Handle --help / --version (print and exit without building)
  if (cliOptions.exitRequested === 'help') {
    printHelp();
    return;
  }
  if (cliOptions.exitRequested === 'version') {
    printVersion();
    return;
  }

  // Wire log level from CLI flags
  logger.setLevel(cliOptions.logLevel);

  if (cliOptions.command === 'init') {
    const dir = cliOptions.positionals?.[0] ?? '.';
    const written = initProject(dir);
    console.log(
      `Created ${written.length} files in ${dir}:\n  ${written.join('\n  ')}\n` +
        'Next: bun install, then bun run dev. AGENTS.md is the guide to Thane for coding agents.',
    );
    return;
  }

  if (cliOptions.command === 'generate') {
    const [kind, path] = cliOptions.positionals ?? [];
    if (kind !== 'component' || !path) {
      throw new Error(
        '[thane] Usage: thane generate component <name>, or <folder>/<name>: thane generate component ui/user-card',
      );
    }
    const written = generateComponent(path, process.cwd());
    console.log(`Created ${written.join(' and ')}`);
    return;
  }

  if (cliOptions.command === 'types') {
    const generatedCount = await syncProjectTypes(process.cwd());
    if (generatedCount > 0) {
      logger.info('types-sync', `Generated hidden type file(s) for ${generatedCount} route table(s)`);
    }
    return;
  }

  // What follows builds, and with the one Bun this Thane is released for
  const wrongBun = bunProblem(Bun.version);
  if (wrongBun) throw new Error(wrongBun);

  if (cliOptions.command === 'check') {
    // With --json the output is the diagnostics and nothing else
    if (cliOptions.json) logger.setLevel('silent');
    const diagnostics = await runCheck(createBuildConfig({ ...cliOptions, prod: false, serve: false }));
    if (cliOptions.json) for (const diagnostic of diagnostics) console.log(JSON.stringify(diagnostic));
    else console.log(formatCheck(diagnostics));
    const errors = diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length;
    if (errors > 0) throw new ReportedFailure(`Check failed with ${errors} error(s)`, errors);
    return;
  }

  const buildConfig = createBuildConfig(cliOptions);
  await runBuild(buildConfig);
}
