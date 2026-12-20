/**
 * CLI Types for Thane Build Tool
 */

export interface CLIOptions {
  /** Command to execute */
  command: 'build' | 'dev' | 'serve' | 'types' | 'check' | 'init' | 'generate';
  /** The words after `init` and `generate`: the folder, or what to generate and its path */
  positionals?: string[] | undefined;
  /** Production mode */
  prod: boolean;
  /** Enable gzip/brotli compression */
  gzip: boolean;
  /** Write each page of a production build with the content the app shows on it */
  prerender?: boolean | undefined;
  /** Entry point file */
  entry?: string | undefined;
  /** Output directory */
  outDir?: string | undefined;
  /** Assets source directory */
  assetsDir?: string | undefined;
  /** Folder whose files are copied to the root of the output (default: ./public) */
  publicDir?: string | undefined;
  /** Root HTML file (default: ./index.html) */
  html?: string | undefined;
  /** Start dev server after build */
  serve: boolean;
  /** Logging verbosity: 'silent' | 'normal' | 'verbose' */
  logLevel: import('../types.js').LogLevel;
  /** Optional config file path passed via --config */
  configPath?: string | undefined;
  /** Strip console.* calls (default: true in prod, false in dev) */
  dropConsole?: boolean | undefined;
  /** Strip debugger statements (default: true in prod, false in dev) */
  dropDebugger?: boolean | undefined;
  /** Generate source maps (default: true in dev, false in prod) */
  sourcemap?: boolean | undefined;
  /** Fail the build on a TypeScript type error (default: true; false prints them as warnings) */
  strictTypeCheck?: boolean | undefined;
  /** Dev server port (default: 4200) */
  port?: number | undefined;
  /** Auto-open browser on dev server start (default: false) */
  open?: boolean | undefined;
  /** Dev server host address. true or '0.0.0.0' for LAN access (default: 'localhost') */
  host?: string | boolean | undefined;
  /** Public base path for deployed assets (default: '/') */
  base?: string | undefined;
  /** Override browser/JS targets for esbuild (default: Thane defaults) */
  target?: string[] | undefined;
  /** Include content hashes in output filenames (default: true) */
  hashFileNames?: boolean | undefined;
  /** Compile-time global constant replacements (esbuild define) */
  define?: Record<string, string> | undefined;
  /** Only env vars with this prefix are injected as defines (default: 'THANE_') */
  envPrefix?: string | undefined;
  /** Clear output directory before building (default: true) */
  emptyOutDir?: boolean | undefined;
  /** `--empty-out-dir` was on the command line: an output folder outside the project is emptied too */
  emptyOutside?: boolean | undefined;
  /** Enable code splitting (default: true) */
  splitting?: boolean | undefined;
  /** How to handle legal/license comments: 'none' | 'eof' | 'linked' | 'external' (default: 'none') */
  legalComments?: 'none' | 'eof' | 'linked' | 'external' | undefined;
  /** Write esbuild's metafile to .thane/metafile.json for bundle analysis (default: false) */
  analyze?: boolean | undefined;
  /** The severity of each lint rule and of THANE419, by code (config file only) */
  lint?: import('../errors.js').LintSeverities | undefined;
  /** `thane check --json`: each diagnostic as one JSON object on a line, and nothing else */
  json?: boolean | undefined;
  /** Set when --help or --version is passed; caller should print and exit */
  exitRequested?: 'help' | 'version' | undefined;
}

/**
 * Build options supported in thane config files.
 */
export interface ThaneBuildOptions {
  /** Production mode */
  prod?: boolean | undefined;
  /** Enable gzip compression */
  gzip?: boolean | undefined;
  /** Write each page of a production build with the content the app shows on it */
  prerender?: boolean | undefined;
  /** Entry point file */
  entry?: string | undefined;
  /** Output directory */
  outDir?: string | undefined;
  /** Assets source directory */
  assetsDir?: string | undefined;
  /** Folder whose files are copied to the root of the output (default: ./public) */
  publicDir?: string | undefined;
  /** Root HTML file (default: ./index.html) */
  html?: string | undefined;
  /** Strip console.* calls (default: true in prod, false in dev) */
  dropConsole?: boolean | undefined;
  /** Strip debugger statements (default: true in prod, false in dev) */
  dropDebugger?: boolean | undefined;
  /** Generate source maps (default: true in dev, false in prod) */
  sourcemap?: boolean | undefined;
  /** Fail the build on a TypeScript type error (default: true; false prints them as warnings) */
  strictTypeCheck?: boolean | undefined;
  /** Dev server port (default: 4200) */
  port?: number | undefined;
  /** Auto-open browser on dev server start (default: false) */
  open?: boolean | undefined;
  /** Dev server host address. true or '0.0.0.0' for LAN access (default: 'localhost') */
  host?: string | boolean | undefined;
  /** Public base path for deployed assets (default: '/') */
  base?: string | undefined;
  /** Override browser/JS targets for esbuild */
  target?: string[] | undefined;
  /** Include content hashes in output filenames (default: true) */
  hashFileNames?: boolean | undefined;
  /** Compile-time global constant replacements (esbuild define) */
  define?: Record<string, string> | undefined;
  /** Only env vars with this prefix are injected as defines (default: 'THANE_') */
  envPrefix?: string | undefined;
  /** Clear output directory before building (default: true) */
  emptyOutDir?: boolean | undefined;
  /** Enable code splitting (default: true) */
  splitting?: boolean | undefined;
  /** How to handle legal/license comments: 'none' | 'eof' | 'linked' | 'external' (default: 'none') */
  legalComments?: 'none' | 'eof' | 'linked' | 'external' | undefined;
  /** Write esbuild's metafile to .thane/metafile.json for bundle analysis (default: false) */
  analyze?: boolean | undefined;
  /**
   * The severity of the lint rules and of THANE419, by code: `"off"`, `"warning"` or `"error"`,
   * e.g. `{ "THANE405": "off", "THANE411": "error" }`
   */
  lint?: import('../errors.js').LintSeverities | undefined;
}

/**
 * Config file schema for thane.
 *
 * Supports:
 * - Top-level defaults (`entry`, `outDir`, etc.)
 * - Per-command overrides in `commands`.
 *
 * Precedence: CLI flags > command overrides > top-level config > built-in defaults.
 */
export interface ThaneConfigFile extends ThaneBuildOptions {
  commands?:
    | {
        build?: ThaneBuildOptions | undefined;
        dev?: ThaneBuildOptions | undefined;
        serve?: ThaneBuildOptions | undefined;
        types?: ThaneBuildOptions | undefined;
        check?: ThaneBuildOptions | undefined;
      }
    | undefined;
}

export interface BuildConfig {
  /** Entry points for the build */
  entryPoints: string[];
  /**
   * Directory that owns the project being built: type sync and type checking are scoped to it.
   * Defaults to the nearest ancestor of the first entry point that contains a tsconfig.json or package.json.
   */
  projectRoot?: string | undefined;
  /** Output directory */
  outDir: string;
  /** Assets input directory */
  assetsInputDir?: string | undefined;
  /** Assets output directory */
  assetsOutputDir?: string | undefined;
  /** Folder whose files are copied to the root of the output */
  publicInputDir?: string | undefined;
  /** Input HTML file path */
  inputHTMLFilePath: string;
  /** Output HTML file path */
  outputHTMLFilePath: string;
  /** Whether in production mode */
  isProd: boolean;
  /** Whether to start dev server */
  serve: boolean;
  /** Whether to use gzip/brotli compression */
  useGzip: boolean;
  /** Whether a production build writes its pages with the app's content in them */
  prerender: boolean;
  /** Whether to strip console.* calls from the bundle */
  dropConsole: boolean;
  /** Whether to strip debugger statements from the bundle */
  dropDebugger: boolean;
  /** Whether to generate source maps */
  sourcemap: boolean;
  /** Whether a type error fails the build; when false, type errors are printed as warnings */
  strictTypeCheck: boolean;
  /** Dev server port */
  port: number;
  /** Auto-open browser on dev server start */
  open: boolean;
  /** Dev server host address */
  host: string;
  /** Public base path for deployed assets */
  base: string;
  /** esbuild browser/JS targets */
  target: string[];
  /** Include content hashes in output filenames */
  hashFileNames: boolean;
  /** Compile-time global constant replacements */
  define: Record<string, string>;
  /** Env var prefix for automatic define injection */
  envPrefix: string;
  /** Clear output directory before building */
  emptyOutDir: boolean;
  /** Empty an output folder that lies outside the project, or is a link: the command line asked for it */
  emptyOutside?: boolean | undefined;
  /** Enable code splitting */
  splitting: boolean;
  /** Legal/license comment handling */
  legalComments: 'none' | 'eof' | 'linked' | 'external';
  /** Write esbuild's metafile to .thane/metafile.json for bundle analysis */
  analyze: boolean;
  /** The severity of lint rules and compiler warnings, by code */
  lint: import('../errors.js').LintSeverities;
}
