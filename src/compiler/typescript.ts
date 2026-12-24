/**
 * The one module that runs the TypeScript compiler, as bundler.ts is the one that runs Bun's bundler.
 *
 * TypeScript 7 is a native program. Its API starts it as a process of its own and waits for each answer:
 *
 * - a parse is one question. Its answer is the whole syntax tree, which is read here without asking again, and
 *   stays readable when the compiler has let the file go;
 * - a program is one question, its diagnostics another, and each type or symbol one more.
 *
 * The process starts with the first question of a command, answers every one after it (each rebuild of
 * `thane dev` among them), and ends when the command does.
 *
 * What a syntax tree is made of (its types, its guards, `SyntaxKind`) is plain code and starts nothing: a module
 * that only reads a tree imports it from `typescript/ast`.
 */
import { existsSync } from 'node:fs';
import type { SourceFile } from 'typescript/ast';
import { createFileSystemLayer } from 'typescript/fs';
import {
  API,
  sortAndDeduplicateDiagnostics,
  type Diagnostic,
  type ModuleResolver,
  type ParsedCommandLine,
  type Program,
  type RawCompilerOptions,
  type ReadConfigFileResponse,
} from 'typescript/sync';
import { openTransport } from './typescript-transport.js';

/** Bun gives a child's pipes no descriptor to wait on where TypeScript looks for one: there the API is given a transport */
const start = (): API =>
  process.versions['bun'] && process.platform !== 'win32'
    ? new API({ transport: openTransport(process.cwd(), caseSensitive) })
    : new API({ cwd: process.cwd() });

let running: API | undefined;

/**
 * Ask the compiler. A compiler that failed a question is let go, since its process may have ended with it: the
 * next question starts another, so `thane dev` builds again after a save.
 */
const ask = <T>(question: (api: API) => T): T => {
  try {
    return question((running ??= start()));
  } catch (error) {
    const failed = running;
    running = undefined;
    failed?.close();
    throw error;
  }
};

/** A path as TypeScript writes one */
export const slashes = (file: string): string => file.replaceAll('\\', '/');

/** Whether two names that differ in case alone are two files here */
const caseSensitive = !existsSync(process.execPath.toUpperCase());

/** One name for a file, however its case is written, to tell files apart by */
export const canonicalName = (file: string): string => (caseSensitive ? file : file.toLowerCase());

/** The syntax tree of a TypeScript source. The file need not exist: `fileName` names the tree. */
export const parse = (fileName: string, text: string): SourceFile =>
  ask((api) => {
    const lease = api.createSourceFile(slashes(fileName), text);
    lease.dispose();
    return lease.sourceFile;
  });

const expressions = new Map<string, SourceFile>();

/**
 * The syntax tree of an expression, read in parentheses: a position in it is one more than in the expression.
 * The compiler reads a template's expressions once for each thing it asks of them, and each is parsed once.
 */
export const parseExpression = (expression: string): SourceFile => {
  let tree = expressions.get(expression);
  if (!tree) {
    // `thane dev` meets a new one with each edit
    if (expressions.size >= 5000) expressions.clear();
    tree = parse('expression.ts', `(${expression})`);
    expressions.set(expression, tree);
  }
  return tree;
};

/** The errors a parser finds in a source by itself, such as `const a = ;` */
export const syntaxErrors = (fileName: string, text: string): readonly Diagnostic[] =>
  ask((api) => api.transpileModule(text, { fileName: slashes(fileName), reportDiagnostics: true }).diagnostics ?? []);

/** The object a JSON file with comments holds, or the error it does not parse with */
export const readConfigFile = (file: string): ReadConfigFileResponse => ask((api) => api.readConfigFile(slashes(file)));

/** The options and the files of a `tsconfig.json`, with what it extends, and what is wrong in it */
export const parseConfigFile = (file: string): ParsedCommandLine => ask((api) => api.parseConfigFile(slashes(file)));

/** Module resolution as a program with these options resolves */
export const createModuleResolver = (options: RawCompilerOptions): ModuleResolver =>
  ask((api) => api.createModuleResolver(options));

/** What a program finds wrong, once each and in the order of the files, as `tsc` reports it */
export const errorsOf = (program: Program): Diagnostic[] =>
  sortAndDeduplicateDiagnostics([
    ...program.getProgramDiagnostics(),
    ...program.getSyntacticDiagnostics(),
    ...program.getBindDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...program.getSemanticDiagnostics(),
  ]);

/** A program, which the compiler holds until `end` */
export interface HeldProgram {
  program: Program;
  end: () => void;
}

/**
 * A program over the files on disk, but for those in `files`: each is read as the text it is given there, whether
 * or not it exists.
 */
export const createProgram = (
  rootNames: readonly string[],
  options: RawCompilerOptions,
  files: ReadonlyMap<string, string> = new Map(),
): HeldProgram =>
  ask((api) => {
    const snapshot = api.createSnapshot({
      createPrograms: [{ rootFiles: rootNames.map(slashes), compilerOptions: options }],
      // A file changes between two builds of `thane dev` without a word to the compiler
      fileNotifications: { invalidateAll: true },
      ...(files.size > 0 && { fileSystem: createFileSystemLayer([...files]) }),
    });
    return { program: snapshot.operation.createdPrograms[0], end: () => snapshot.dispose() };
  });
