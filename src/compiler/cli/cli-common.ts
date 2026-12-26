import { existsSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { flattenDiagnosticMessage } from 'typescript/sync';
import { readConfigFile } from '../typescript.js';
import type { CLIOptions, BuildConfig, ThaneBuildOptions, ThaneConfigFile } from './types.js';
import { runBuild } from './build.js';
import { formatCheck, runCheck } from './check.js';
import { ErrorCode, ReportedFailure } from '../errors.js';
import { allRules } from '../plugins/thane-linter/rules/index.js';
import { syncProjectTypes } from '../plugins/router-typegen/router-typegen.js';
import { logger } from '../utils/index.js';
import { closestName } from '../utils/closest-name.js';
import { bunProblem, bunVersion, thaneVersion } from './own-package.js';
import { BROWSER_VARIABLE } from './prerender/browser.js';
import { generateComponent, initProject } from './scaffold.js';
import { settleWorkingDirectory, withCapitalDrive } from './drive-letter.js';

type BuildCommand = keyof NonNullable<ThaneConfigFile['commands']>;
/** The commands that build or check, which thane.config.json's `commands` can set options for */
const BUILD_COMMANDS: ReadonlySet<string> = new Set([
  'build',
  'dev',
  'serve',
  'types',
  'check',
] satisfies BuildCommand[]);
const COMMANDS: ReadonlySet<string> = new Set([...BUILD_COMMANDS, 'init', 'generate']);
const isBuildCommand = (command: string): command is BuildCommand => BUILD_COMMANDS.has(command);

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
  /** Flags that store a fixed value */
  set?: Record<string, OptionValue>;
  /** A flag that takes the next argument */
  flag?: string;
  /** Reads the argument; without one the flag needs it. Its fallback is the value of a flag alone. */
  parse?: (value: string | undefined) => OptionValue;
  /** Also read from config files (top level and per command); a path there is one from the file's folder */
  config?: true | 'path';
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
  { key: 'entry', flag: '--entry', config: 'path' },
  { key: 'outDir', flag: '--out', config: 'path' },
  { key: 'assetsDir', flag: '--assets', config: 'path' },
  { key: 'publicDir', flag: '--public', config: 'path' },
  { key: 'html', flag: '--html', config: 'path' },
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

/** Each flag with the option it sets, and either its fixed value or the reader of its argument */
const FLAGS = new Map<string, { key: keyof CLIOptions; value?: OptionValue; parse?: OptionSpec['parse'] }>();
for (const { key, set = {}, flag, parse } of OPTIONS) {
  for (const [name, value] of Object.entries(set)) FLAGS.set(name, { key, value });
  const needed = (value: string | undefined): string => {
    if (!value) throw new Error(`${flag} is given without a value. Run 'thane --help' to see what it takes.`);
    return value;
  };
  if (flag) FLAGS.set(flag, { key, parse: parse ?? needed });
}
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

const getPositionalCommand = (args: string[]): CLIOptions['command'] | undefined => {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (FLAGS.get(arg)?.parse)
      i++; // skip the value
    else if (COMMANDS.has(arg)) return arg as CLIOptions['command'];
  }
  return undefined;
};

/** The options that a section of a config file sets. Its paths are from the file's folder, `dir` */
const optionsOfConfig = (section: ThaneBuildOptions | undefined, dir: string): Partial<CLIOptions> => {
  const options: Partial<CLIOptions> = {};
  for (const { key, config } of OPTIONS) {
    const value = config && section?.[key as keyof ThaneBuildOptions];
    if (value != null) setOption(options, key, config === 'path' && value ? resolve(dir, value as string) : value);
  }
  return options;
};

const loadConfigFile = (configPath?: string): { path: string; config: ThaneConfigFile } | undefined => {
  const path = (configPath ? [configPath] : ['thane.config.json', 'thane.config.jsonc'])
    .map((name) => resolve(name))
    .find((file) => existsSync(file));
  if (!path) {
    if (configPath) throw new Error(`Config file not found: '${configPath}'. Ensure the --config path is correct.`);
    return undefined;
  }

  const { config, error } = readConfigFile(path);
  if (error) throw new Error(`Invalid config file at ${path}: ${flattenDiagnosticMessage(error, '\n')}`);
  if (!isPlainObject(config)) throw new Error(`Invalid config file at ${path}: expected a JSON object.`);
  return { path, config: config as ThaneConfigFile };
};

const LINT_SEVERITIES: ReadonlySet<string> = new Set(['off', 'warning', 'error']);

/**
 * The codes `lint` sets: each lint rule's, THANE419 and THANE437, which the type check reports, and THANE438, which
 * the linter does beside its rules. The severity of any other code is read by nothing: the compiler's own errors
 * stay errors.
 */
const LINT_CODES: readonly string[] = [
  ...new Set([
    ...allRules.map((rule) => rule.code),
    ErrorCode.NO_WRITE_TO_COMPUTED,
    ErrorCode.NO_DEAD_LINK,
    ErrorCode.COMPONENT_SELECTOR,
  ]),
].sort();

/** The codes as a sentence reads them: `THANE400, THANE403 to THANE405, … and THANE427 to THANE438` */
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

/** What the command line gives, and nothing else */
const readArgs = (args: string[]): Partial<CLIOptions> & Pick<CLIOptions, 'command'> => {
  const named = getPositionalCommand(args);
  const options: Partial<CLIOptions> & Pick<CLIOptions, 'command'> = { command: named ?? DEFAULT_OPTIONS.command };

  // The command's own position: the words after init and generate are theirs
  const commandAt = named ? args.indexOf(named) : -1;
  const takesWords = !BUILD_COMMANDS.has(options.command);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    const flag = FLAGS.get(arg);
    if (flag?.parse) {
      // A flag that takes the next argument is given alone when there is none, or when that is a flag
      const next = args[i + 1];
      setOption(options, flag.key, flag.parse(next === undefined || next.startsWith('-') ? undefined : args[++i]));
    } else if (flag) {
      setOption(options, flag.key, flag.value);
    } else if (arg === '--target') {
      throw new Error(`--target: ${TARGET_IS_GONE}`);
    } else if (arg.startsWith('-')) {
      console.warn(`Warning: Unknown flag '${arg}'. Run 'thane --help' to see available options.`);
    } else if (takesWords && i > commandAt && arg !== '') {
      (options.positionals ??= []).push(arg);
    } else if (arg !== '' && !COMMANDS.has(arg)) {
      console.warn(`Warning: Unknown command '${arg}'. Run 'thane --help' to see available commands.`);
    }
  }

  // Said on the command line, which a config file cannot do: see cli/out-dir.ts
  if (args.includes('--empty-out-dir')) options.emptyOutside = true;
  return options;
};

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

/** What `thane dev --prod` says: it served a development build, and nothing told that it was one */
export const DEV_HAS_NO_PROD =
  '`thane dev` serves a development build. To build and serve the production one, write: thane serve --prod';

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
  // the bundle, and any package in it, could then read every variable of the machine that builds. The browser of a
  // prerender is the build's own setting, and a path of that machine.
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
  // One that is not set reads as undefined: a browser has no `import.meta.env`, and the read would throw as the page
  // starts. The object is empty, so that no value is in a bundle that does not name it
  const envDefines: Record<string, string> = { 'import.meta.env': '{}' };
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith(envPrefix) && key !== BROWSER_VARIABLE && value !== undefined) {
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

/** The options a command runs with: the command line's, over the config file's for the command, over its others */
export function resolveCLIOptions(args: string[]): CLIOptions {
  const given = readArgs(args);
  const { command, exitRequested } = given;
  const options: CLIOptions = { ...DEFAULT_OPTIONS, ...given };
  // A command that builds nothing reads no config
  if (exitRequested || !isBuildCommand(command)) return options;
  if (command === 'dev' && given.prod) throw new Error(DEV_HAS_NO_PROD);

  const loaded = loadConfigFile(given.configPath);
  if (loaded) {
    const { path, config } = loaded;
    warnAboutUnreadConfig(config as Record<string, unknown>, path);
    const dir = dirname(path);
    const ofCommand = optionsOfConfig(config.commands?.[command], dir);
    Object.assign(options, optionsOfConfig(config, dir), ofCommand, given, { configPath: path });
  }
  // A config file's `prod` is for the commands that have one
  if (command === 'dev') options.prod = false;
  if (command === 'dev' || command === 'serve') options.serve = true;
  for (const { key, config } of OPTIONS) {
    const value = options[key as keyof CLIOptions];
    if (config === 'path' && typeof value === 'string')
      setOption(options, key as keyof CLIOptions, withCapitalDrive(value));
  }
  return options;
}

export async function cliMain(): Promise<void> {
  settleWorkingDirectory();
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
