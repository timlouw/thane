import ts from 'typescript';
import path from 'node:path';
import type { OnStartResult, Plugin } from '../../bundler.js';
import { syncProjectTypes } from '../router-typegen/router-typegen.js';
import { collectFilesRecursively, logger, PLUGIN_NAME, sourceCache, supportsColor } from '../../utils/index.js';
import {
  ErrorCode,
  ReportedFailure,
  createDiagnostic,
  displayPath,
  snippet,
  toBuildMessage,
  withConfiguredSeverity,
  type LintSeverities,
} from '../../errors.js';
import type { Diagnostic } from '../../types.js';
import { TEMPLATE_TYPES_DECLARATION, rewriteTemplates, type RewrittenSource } from './template-types.js';
import { createTypeSource, type TypeSource } from '../../utils/callee-kinds.js';
import { writeToComputed } from './computed-writes.js';
import { withExportHint } from './missing-exports.js';
import { uncalledSignalErrors } from './uncalled-signals.js';

const NAME = PLUGIN_NAME.TYPE_CHECK;

/** What a type check of a project found */
export interface TypeCheckResult {
  /**
   * The diagnostics that are the build's own: a computed called with an argument (THANE419, computed-writes.ts)
   * and a signal a template is given without its call (THANE414, uncalled-signals.ts), with the severity `lint`
   * gives the code. An error among them fails the build, strict or not.
   */
  own: Diagnostic[];
  /**
   * Why no check ran (THANE200): the project has no tsconfig.json, or it cannot be read. It fails the build,
   * strict or not: without the types the compiler cannot tell which values are signals.
   */
  config?: Diagnostic;
  /**
   * The type check's own diagnostics, located in the sources as written. The ones that are reported as THANE419
   * or THANE414 are left out.
   */
  typeErrors: ts.Diagnostic[];
}

/**
 * Print what a type check found, as a build shows it: the build's own diagnostics in their layout, and the type
 * errors in TypeScript's. It returns the number of errors that fail the build: the build's own, and every type
 * error when the check is strict.
 */
const reportTypeCheck = ({ own, config, typeErrors }: TypeCheckResult, strict: boolean): number => {
  if (config) {
    logger.diagnostic(config);
    return 1;
  }
  logger.diagnostics(own);
  const ownErrors = own.filter((diagnostic) => diagnostic.severity === 'error').length;
  if (typeErrors.length === 0) return ownErrors;

  const formatHost: ts.FormatDiagnosticsHost = {
    getCanonicalFileName: (p) => p,
    getCurrentDirectory: ts.sys.getCurrentDirectory,
    getNewLine: () => ts.sys.newLine,
  };
  if (strict) logger.error(NAME, 'Type check failed');
  else logger.warn(NAME, 'Type check found issues');
  console.error('---------------------------------------------------------------');
  // TypeScript's layout with the line of source under each error; its colours only where colours are shown
  const shown = ts.formatDiagnosticsWithColorAndContext(typeErrors, formatHost);
  console.error(supportsColor ? shown : shown.replace(/\x1b\[[0-9;]*m/g, ''));
  console.error('---------------------------------------------------------------');
  return strict ? typeErrors.length + ownErrors : ownErrors;
};

/**
 * The type check itself, once the generated types are in place. Its program is given to `types`, which answers
 * the build's other plugins from it (utils/callee-kinds.ts). It prints nothing but that it runs: what it found
 * is the caller's to show.
 *
 * Only the tsconfig.json in `projectRoot` is read, never a parent directory's, so a build inside a larger
 * repository does not type-check the wrong project.
 */
async function checkProject(
  projectRoot: string,
  types?: TypeSource,
  severities?: LintSeverities,
): Promise<TypeCheckResult> {
  const configPath = path.join(projectRoot, 'tsconfig.json');
  if (!ts.sys.fileExists(configPath)) {
    return {
      own: [],
      typeErrors: [],
      config: createDiagnostic(
        'error',
        ErrorCode.FILE_NOT_FOUND,
        `There is no tsconfig.json in ${displayPath(projectRoot) || 'the project folder'}, so the type check cannot run.`,
        'Add one that extends `thane/tsconfig.json`, as `thane init` writes it.',
      ),
    };
  }

  logger.info(NAME, 'Running TypeScript type check...');

  // TypeScript names the file with forward slashes in a parse error, and fails an assertion when it was given
  // the path with a backslash
  const configFile = ts.readConfigFile(configPath.replaceAll('\\', '/'), ts.sys.readFile);
  if (configFile.error) {
    return {
      own: [],
      typeErrors: [],
      config: createDiagnostic(
        'error',
        ErrorCode.FILE_NOT_FOUND,
        `tsconfig.json could not be read: ${snippet(ts.flattenDiagnosticMessageText(configFile.error.messageText, ' '), 110)}`,
        'Correct the file: it is JSON, and comments are allowed.',
        { file: configPath, line: 0, column: 0 },
      ),
    };
  }

  const parsedConfig = ts.parseJsonConfigFileContent(configFile.config, ts.sys, path.dirname(configPath));
  const generatedTypesRoot = path.join(path.dirname(configPath), '.thane', 'types');
  const generatedTypeFiles = await collectFilesRecursively(generatedTypesRoot, (fileName) =>
    fileName.endsWith('.d.ts'),
  );
  const options: ts.CompilerOptions = { ...parsedConfig.options, noEmit: true };
  const {
    host,
    rootNames: templateTypesRoots,
    mapDiagnostic,
    toChecked,
    ownFile,
  } = templateTypedHost(options, generatedTypesRoot);
  const rootNames = Array.from(new Set([...parsedConfig.fileNames, ...generatedTypeFiles, ...templateTypesRoots]));

  const program = ts.createProgram({ rootNames, options, host });
  types?.use({ program, toChecked });
  // The kinds the check asks itself: the build's, or its own where no build runs
  const kinds = types ?? createTypeSource();
  if (!types) kinds.use({ program, toChecked });
  const own: Diagnostic[] = [];
  const uncalled = uncalledSignalErrors(kinds, severities);
  // The declaration of the template types is the check's own: in a project where `thane` does not resolve, its
  // `Fragment` is `any`, and nothing there is the project's to fix
  const typeErrors = ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file?.fileName !== ownFile)
    .map(mapDiagnostic)
    .filter((d) => {
      // A computed called with an argument, and a signal a template is given without its call, are the build's
      // to report, unless `lint` turns the code off
      const ours = writeToComputed(d, kinds) ?? uncalled.at(d);
      const configured = ours && withConfiguredSeverity(ours, severities);
      if (configured) own.push(configured);
      return !configured;
    })
    .filter((d) => !uncalled.follows(d))
    .map(withExportHint);
  return { own, typeErrors };
}

/**
 * The compiler options that change how a file is parsed or bound, as TypeScript's language service lists them
 * when it shares one parse between programs, and `strict`, which sets `alwaysStrict`
 */
const PARSE_OPTIONS = [
  'target',
  'module',
  'moduleResolution',
  'moduleDetection',
  'jsx',
  'jsxImportSource',
  'importHelpers',
  'strict',
  'alwaysStrict',
  'allowUnusedLabels',
  'allowUnreachableCode',
  'noFallthroughCasesInSwitch',
] as const;

/** One key for the options a program parses a file with: a parse is shared only between requests of one key */
const parseKey = (options: ts.CompilerOptions, request: ts.ScriptTarget | ts.CreateSourceFileOptions): string => {
  const { languageVersion, impliedNodeFormat, jsDocParsingMode } =
    typeof request === 'object'
      ? request
      : { languageVersion: request, impliedNodeFormat: undefined, jsDocParsingMode: undefined };
  return JSON.stringify([
    PARSE_OPTIONS.map((name) => options[name]),
    languageVersion,
    impliedNodeFormat,
    jsDocParsingMode,
  ]);
};

/**
 * The parses the type check keeps from one run to the next (`thane dev` checks again on every rebuild), by file:
 * the rewritten project sources, while their text is the same, and the declaration files (the libraries' and
 * the packages'), while they are unchanged on disk. A program given a parse from an earlier one reuses its
 * binding too. Project sources as written are kept in the build's source cache, which the build reads.
 */
const kept = new Map<string, { key: string; version: string; sourceFile: ts.SourceFile }>();
const keptParse = (fileName: string, key: string, version: string, parse: () => ts.SourceFile | undefined) => {
  const known = kept.get(fileName);
  if (known && known.key === key && known.version === version) return known.sourceFile;
  const sourceFile = parse();
  if (sourceFile) kept.set(fileName, { key, version, sourceFile });
  else kept.delete(fileName);
  return sourceFile;
};

/**
 * A compiler host that serves each project source with its template values typed (template-types.ts), the
 * declaration of their types as one more root file (`ownFile`), the way to map a diagnostic in a rewritten
 * source back to the source as written, and the way from a position in a source as written to the text that
 * was checked (`toChecked`). A program without the DOM library has no event types, so nothing is
 * rewritten. A project source as written is the build's parse when the options agree (sourceCache), so the
 * build does not parse it again; every other parse is kept for the next check (`kept`).
 */
const templateTypedHost = (
  options: ts.CompilerOptions,
  generatedTypesRoot: string,
): {
  host: ts.CompilerHost;
  rootNames: string[];
  mapDiagnostic: (d: ts.Diagnostic) => ts.Diagnostic;
  toChecked: (fileName: string, position: number) => number;
  ownFile?: string;
} => {
  const host = ts.createCompilerHost(options);
  const hasDom = !options.lib || options.lib.some((lib) => lib.toLowerCase().includes('dom'));
  const declarationFile = path.join(generatedTypesRoot, 'template-types.d.ts').replace(/\\/g, '/');
  const rewritten = new Map<string, { rewrite: RewrittenSource; original: ts.SourceFile }>();
  const getSourceFile = host.getSourceFile;
  const fileExists = host.fileExists;
  if (hasDom) host.fileExists = (fileName) => fileName === declarationFile || fileExists.call(host, fileName);
  host.getSourceFile = (fileName, request, onError, shouldCreateNewSourceFile) => {
    const key = parseKey(options, request);
    if (hasDom && fileName === declarationFile) {
      return keptParse(fileName, key, TEMPLATE_TYPES_DECLARATION, () =>
        ts.createSourceFile(fileName, TEMPLATE_TYPES_DECLARATION, request),
      );
    }
    if (fileName.endsWith('.ts') && !fileName.endsWith('.d.ts') && !fileName.includes('/node_modules/')) {
      const shared = sourceCache.getSync(fileName, key, (text) =>
        ts.createSourceFile(fileName, text, request, true, ts.ScriptKind.TS),
      );
      if (!shared) return getSourceFile.call(host, fileName, request, onError, shouldCreateNewSourceFile);
      const rewrite = hasDom ? rewriteTemplates(fileName, shared.source, shared.sourceFile) : null;
      if (!rewrite) return shared.sourceFile;
      rewritten.set(fileName, { rewrite, original: shared.sourceFile });
      return keptParse(fileName, key, rewrite.text, () => ts.createSourceFile(fileName, rewrite.text, request));
    }
    const modified = ts.sys.getModifiedTime?.(fileName)?.getTime();
    if (modified === undefined) return getSourceFile.call(host, fileName, request, onError, shouldCreateNewSourceFile);
    return keptParse(fileName, key, String(modified), () =>
      getSourceFile.call(host, fileName, request, onError, shouldCreateNewSourceFile),
    );
  };
  if (!hasDom) return { host, rootNames: [], mapDiagnostic: (d) => d, toChecked: (_fileName, position) => position };

  /** A diagnostic's file and span, moved from a rewritten source to the source as written. */
  const mapLocation = <
    T extends { file: ts.SourceFile | undefined; start: number | undefined; length: number | undefined },
  >(
    located: T,
  ): T => {
    const entry = located.file && rewritten.get(located.file.fileName);
    if (!entry || located.start === undefined) return located;
    return { ...located, file: entry.original, ...entry.rewrite.toOriginal(located.start, located.length ?? 0) };
  };
  const mapDiagnostic = (diagnostic: ts.Diagnostic): ts.Diagnostic => {
    const mapped = mapLocation(diagnostic);
    return diagnostic.relatedInformation
      ? { ...mapped, relatedInformation: diagnostic.relatedInformation.map(mapLocation) }
      : mapped;
  };
  const toChecked = (fileName: string, position: number): number =>
    rewritten.get(fileName)?.rewrite.toRewritten(position) ?? position;
  return { host, rootNames: [declarationFile], mapDiagnostic, toChecked, ownFile: declarationFile };
};

export const TSCTypeCheckerPlugin = (options?: {
  strict?: boolean;
  projectRoot?: string | undefined;
  /** Given the program of each check, for the build's other plugins to ask (utils/callee-kinds.ts) */
  types?: TypeSource | undefined;
  /** The severity of each code, from thane.config.json's `lint`, for the diagnostics that are the build's own */
  severities?: LintSeverities | undefined;
  /**
   * Given what each check found, in place of printing it and failing the build on it: `thane check` shows it
   * with what the build's other plugins report
   */
  collect?: ((result: TypeCheckResult) => void) | undefined;
}): Plugin => {
  const strict = options?.strict ?? true;
  /** Whether the build's check made a program: only then is a file it did not read a file left out of it */
  let checked = false;
  const projectRoot = (): string => path.resolve(options?.projectRoot ?? process.cwd());
  /** A source of the project itself: not a package's, and not a file from outside the project's folder */
  const ofProject = (file: string): boolean => {
    const inside = path.relative(projectRoot(), file);
    return inside !== '' && !inside.startsWith('..') && !path.isAbsolute(inside) && !file.includes('node_modules');
  };

  /** Runs in onStart: the bundler waits for it, and never overlaps two builds. */
  const runTypeCheck = async (): Promise<OnStartResult | undefined> => {
    // A build that makes no program (a failed sync, no tsconfig.json) has no types to ask
    options?.types?.use(null);
    checked = false;
    // The build's only type sync, before the check reads its files. A sync that fails still fails
    // the build, reported under the sync's name as when it was a plugin of its own.
    let generatedCount: number;
    try {
      generatedCount = await syncProjectTypes(projectRoot());
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      return { errors: [{ text, pluginName: PLUGIN_NAME.TYPES_SYNC }] };
    }
    if (generatedCount > 0) {
      logger.info(PLUGIN_NAME.TYPES_SYNC, `Generated hidden type file(s) for ${generatedCount} route table(s)`);
    }
    // A check that cannot run throws, and the build fails on it: a check that did not run has not passed
    const result = await checkProject(projectRoot(), options?.types, options?.severities);
    checked = !result.config;
    if (options?.collect) {
      options.collect(result);
      return undefined;
    }
    const failed = reportTypeCheck(result, strict);
    // Without a tsconfig.json there are no types, and the build stops, strict or not
    if (result.config) return { errors: [toBuildMessage(result.config)] };
    // A strict check fails the build on a type error. It has printed them: the failure says how many there are
    if (strict && result.typeErrors.length > 0) {
      throw new ReportedFailure(`TypeScript type check failed with ${failed} error(s)`, failed);
    }
    // An error of the build's own fails the build, whether a type error does or not
    if (failed > 0) {
      return { errors: result.own.filter((diagnostic) => diagnostic.severity === 'error').map(toBuildMessage) };
    }
    return undefined;
  };

  return {
    name: NAME,
    setup(build) {
      build.onStart(() => runTypeCheck());
      // A source of the project that the build compiles and the check did not read: the entry, or a file it
      // reaches, outside what tsconfig.json includes. The compiler would tell its signals from its functions by
      // syntax alone. A file from outside the project's folder (a package's, the framework's own) is not the
      // project's to include
      const types = options?.types;
      if (!types) return;
      build.onLoad({ filter: /\.ts$/ }, (args) => {
        if (!checked || args.namespace !== 'file' || !ofProject(args.path) || types.has(args.path)) {
          return undefined;
        }
        const diagnostic = createDiagnostic(
          'error',
          ErrorCode.UNCHECKED_SOURCE,
          'The build compiles this file, and the type check did not read it: `tsconfig.json` does not include it.',
          "Add the file's folder to `include` in `tsconfig.json`: the compiler follows signals by their types.",
          { file: args.path, line: 0, column: 0 },
        );
        logger.diagnostic(diagnostic);
        // A check reports it with the rest, and goes on to the files this one imports
        return options.collect ? undefined : { errors: [toBuildMessage(diagnostic)] };
      });
    },
  };
};

/**
 * Lets go of a build's program when the build has ended, so that `thane dev` holds no program, and no checker,
 * from one build to the next. It is registered last: the bundler ends the plugins in their order, and the one
 * before it compiles the build's hot updates as it ends, which ask the types too.
 */
export const TypesEndPlugin = (types: TypeSource): Plugin => ({
  name: `${NAME}-end`,
  setup(build) {
    build.onEnd(() => types.use(null));
  },
});
