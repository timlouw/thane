import { existsSync } from 'node:fs';
import path from 'node:path';
import type { SourceFile } from 'typescript/ast';
import {
  flattenDiagnosticMessage,
  formatDiagnosticsWithColorAndContext,
  type Diagnostic as TypeDiagnostic,
  type RawCompilerOptions,
} from 'typescript/sync';
import { createProgram, errorsOf, parseConfigFile, readConfigFile, slashes } from '../../typescript.js';
import type { OnStartResult, Plugin } from '../../bundler.js';
import { syncProjectTypes } from '../router-typegen/router-typegen.js';
import {
  collectFilesRecursively,
  isInside,
  logger,
  PLUGIN_NAME,
  sourceCache,
  supportsColor,
} from '../../utils/index.js';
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
import { createModuleResolver, type ModuleResolver } from '../../utils/module-graph.js';
import { createTypeSource, type CheckedProgram, type TypeSource } from '../../utils/callee-kinds.js';
import { writeToComputed } from './computed-writes.js';
import { deadLinkErrors, linksOf, withLinksOfApp, withPathHint, type LinksOf, type WrittenLink } from './dead-links.js';
import { withExportHint } from './missing-exports.js';
import { withOwnTypeHint } from './self-mounted.js';
import { uncalledSignalErrors } from './uncalled-signals.js';

const NAME = PLUGIN_NAME.TYPE_CHECK;

/** TypeScript's code for a tsconfig.json that includes no file */
const NO_INPUTS = 18003;

/** What a type check of a project found */
export interface TypeCheckResult {
  /**
   * The diagnostics that are the build's own: a computed called with an argument (THANE419, computed-writes.ts), a
   * signal a template is given without its call (THANE414, uncalled-signals.ts) and a link to a path that no route
   * has (THANE437, dead-links.ts), with the severity `lint` gives the code. An error among them fails the build,
   * strict or not.
   */
  own: Diagnostic[];
  /**
   * Why no check ran (THANE200): the project has no tsconfig.json, or it cannot be read. It fails the build,
   * strict or not: without the types the compiler cannot tell which values are signals.
   */
  config?: Diagnostic;
  /**
   * The type check's own diagnostics, located in the sources as written. The ones that are reported as THANE419,
   * THANE414 or THANE437 are left out.
   */
  typeErrors: TypeDiagnostic[];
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

  if (strict) logger.error(NAME, 'Type check failed');
  else logger.warn(NAME, 'Type check found issues');
  console.error('---------------------------------------------------------------');
  // TypeScript's layout with the line of source under each error; its colours only where colours are shown
  const shown = formatDiagnosticsWithColorAndContext(typeErrors, {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: () => slashes(process.cwd()),
    getNewLine: () => '\n',
  });
  console.error(supportsColor ? shown : shown.replace(/\x1b\[[0-9;]*m/g, ''));
  console.error('---------------------------------------------------------------');
  return strict ? typeErrors.length + ownErrors : ownErrors;
};

/** The result of a check that could not run, and why (THANE200) */
const notChecked = (message: string, fix: string, location?: Diagnostic['location']): TypeCheckResult => ({
  own: [],
  typeErrors: [],
  config: createDiagnostic('error', ErrorCode.FILE_NOT_FOUND, message, fix, location),
});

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
  entryPoints?: string[],
): Promise<TypeCheckResult> {
  const configPath = path.join(projectRoot, 'tsconfig.json');
  if (!existsSync(configPath)) {
    return notChecked(
      `There is no tsconfig.json in ${displayPath(projectRoot) || 'the project folder'}, so the type check cannot run.`,
      'Add one that extends `thane/tsconfig.json`, as `thane init` writes it.',
    );
  }

  logger.info(NAME, 'Running TypeScript type check...');

  const configFile = readConfigFile(configPath);
  if (configFile.error) {
    return notChecked(
      `tsconfig.json could not be read: ${snippet(flattenDiagnosticMessage(configFile.error, ' '), 110)}`,
      'Correct the file: it is JSON, and comments are allowed.',
      { file: configPath, line: 0, column: 0 },
    );
  }

  const { fileNames, options, errors } = parseConfigFile(configPath);
  // An `extends` that is not there, a misspelled option. A file it leaves out is THANE203, which names the file.
  const configErrors = errors.filter(({ code }) => code !== NO_INPUTS);
  const generatedTypesRoot = path.join(projectRoot, '.thane', 'types');
  const generatedTypeFiles = await collectFilesRecursively(generatedTypesRoot, (fileName) =>
    fileName.endsWith('.d.ts'),
  );
  const checked = typedProgram(
    [...fileNames, ...generatedTypeFiles.map(slashes)],
    { ...options, noEmit: true },
    slashes(path.join(generatedTypesRoot, 'template-types.d.ts')),
    severities?.[ErrorCode.NO_DEAD_LINK] === 'off' ? undefined : createModuleResolver(projectRoot),
  );
  // The kinds the check asks itself: the build's, or its own where no build runs
  const kinds = types ?? createTypeSource();
  kinds.use(checked);
  try {
    const own: Diagnostic[] = [];
    const uncalled = uncalledSignalErrors(kinds, checked.asWritten, severities);
    const all = checked.diagnostics();
    const found = entryPoints ? await withLinksOfApp(all, checked.linkAt, entryPoints, projectRoot) : all;
    const links = deadLinkErrors(found, checked.linkAt, checked.asWritten);
    const typeErrors = found
      .filter((d) => {
        // A computed called with an argument, a signal a template is given without its call and a link that no route
        // has are the build's to report, unless `lint` turns the code off
        const ours = writeToComputed(d, kinds, checked.asWritten) ?? uncalled.at(d) ?? links.at(d);
        const configured = ours && withConfiguredSeverity(ours, severities);
        if (configured) own.push(configured);
        return !configured;
      })
      .filter((d) => !uncalled.follows(d) && !links.follows(d))
      .map((d) => withPathHint(withExportHint(d), checked.asWritten));
    return { own, typeErrors: [...configErrors, ...withOwnTypeHint(typeErrors, checked.asWritten)] };
  } finally {
    if (!types) kinds.use(null);
  }
}

/** A TypeScript source that may hold templates: the project's own, and not a declaration or a package's */
const isProjectSource = (fileName: string): boolean =>
  fileName.endsWith('.ts') && !fileName.endsWith('.d.ts') && !fileName.includes('/node_modules/');

/** The lines TypeScript shows of a span: all of it, or the first two and the last two when it is longer than four */
const shownLines = (file: SourceFile, first: number, last: number): { line: number; text: string }[] => {
  const lines = last - first >= 4 ? [first, first + 1, last - 1, last] : range(first, last);
  const starts = file.getLineStarts();
  return lines.map((line) => ({ line, text: file.text.slice(starts[line], starts[line + 1]) }));
};
const range = (first: number, last: number): number[] => Array.from({ length: last - first + 1 }, (_, i) => first + i);

/** A program that a check has made, over sources whose template values are typed */
interface TypedProgram extends CheckedProgram {
  /** What the program finds wrong, each located in its source as written */
  diagnostics: () => TypeDiagnostic[];
  /** The parse of a project source as written, which is the build's own (sourceCache) */
  asWritten: (fileName: string) => SourceFile | undefined;
  /** The path that a source writes where a diagnostic of it is */
  linkAt: (diagnostic: TypeDiagnostic) => WrittenLink | undefined;
}

/**
 * The program of the project, which reads each project source with its template values typed (template-types.ts),
 * and the declaration of their types as one more file, `declarationFile`, which is not on disk. A diagnostic in
 * such a source is moved back to the source as written. A program without the DOM library has no event types, so
 * nothing is typed there. The links are followed by `resolveLinks`, and not checked without it.
 */
const typedProgram = (
  fileNames: string[],
  options: RawCompilerOptions,
  declarationFile: string,
  resolveLinks: ModuleResolver | undefined,
): TypedProgram => {
  const hasDom = !options.lib || options.lib.some((lib) => lib.toLowerCase().includes('dom'));
  const roots = [...new Set(hasDom ? [...fileNames, declarationFile] : fileNames)];
  const files = new Map<string, string>(hasDom ? [[declarationFile, TEMPLATE_TYPES_DECLARATION]] : []);
  const rewritten = new Map<string, RewrittenSource>();
  const asWritten = (fileName: string): SourceFile | undefined => sourceCache.getSync(fileName)?.sourceFile;

  const read = new Map<string, SourceFile>();
  let links: LinksOf = new Map();
  /**
   * Type the templates of the project's sources, and say whether one that had not been read yet has any. A link may be
   * written in one source and used in another, so all of them are typed again with those
   */
  const typeTemplates = (names: readonly string[]): boolean => {
    const added = new Set(hasDom ? names.filter((name) => !read.has(name) && isProjectSource(name)) : []);
    for (const name of added) {
      const written = asWritten(name);
      if (written) read.set(name, written);
      else added.delete(name);
    }
    if (added.size === 0) return false;
    if (resolveLinks) links = linksOf([...read.values()], resolveLinks);
    let typed = false;
    for (const [name, written] of read) {
      const rewrite = rewriteTemplates(written, links.get(written));
      if (!rewrite) continue;
      files.set(name, rewrite.text);
      rewritten.set(name, rewrite);
      typed ||= added.has(name);
    }
    return typed;
  };

  typeTemplates(roots);
  let held = createProgram(roots, options, files);
  // A source that tsconfig.json does not include is known when another has imported it: with templates of its own,
  // the program is made again
  while (typeTemplates(held.program.getSourceFileNames())) {
    held.end();
    held = createProgram(roots, options, files);
  }
  const { program, end } = held;

  /** A diagnostic of a source that was typed, moved to the source as written */
  const toWritten = (d: TypeDiagnostic): TypeDiagnostic => {
    const rewrite = d.fileName && rewritten.get(d.fileName);
    const file = rewrite && asWritten(d.fileName!);
    const relatedInformation = d.relatedInformation?.map(toWritten);
    if (!file) return { ...d, relatedInformation };
    const { start, length } = rewrite.toOriginal(d.pos, d.end - d.pos);
    const startPosition = file.getLineAndCharacterOfPosition(start);
    const endPosition = file.getLineAndCharacterOfPosition(start + length);
    return {
      ...d,
      pos: start,
      end: start + length,
      startPosition,
      endPosition,
      sourceLines: shownLines(file, startPosition.line, endPosition.line),
      relatedInformation,
    };
  };

  return {
    program,
    end,
    asWritten,
    linkAt: ({ fileName, pos }) => {
      const file = fileName === undefined ? undefined : read.get(fileName);
      return file && links.get(file)?.written.get(pos);
    },
    // The declaration of the template types is the check's own: in a project where `thane` does not resolve, its
    // `Fragment` is `any`, and nothing there is the project's to fix
    diagnostics: () =>
      errorsOf(program)
        .filter((d) => d.fileName !== declarationFile)
        .map(toWritten),
    toChecked: (fileName, position) => rewritten.get(fileName)?.toRewritten(position) ?? position,
  };
};

export const TSCTypeCheckerPlugin = (options?: {
  strict?: boolean;
  projectRoot?: string | undefined;
  /** Given the program of each check, for the build's other plugins to ask (utils/callee-kinds.ts) */
  types?: TypeSource | undefined;
  /** The app's entry points: the links of the files they reach are checked, and without them those of every file */
  entryPoints?: string[] | undefined;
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
  const ofProject = (file: string): boolean => isInside(projectRoot(), file) && !file.includes('node_modules');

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
    const result = await checkProject(projectRoot(), options?.types, options?.severities, options?.entryPoints);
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
 * Lets go of a build's program when the build has ended, so that the compiler holds none from one build of
 * `thane dev` to the next. It is registered last: the bundler ends the plugins in their order, and the one
 * before it compiles the build's hot updates as it ends, which ask the types too.
 */
export const TypesEndPlugin = (types: TypeSource): Plugin => ({
  name: `${NAME}-end`,
  setup(build) {
    build.onEnd(() => types.use(null));
  },
});
