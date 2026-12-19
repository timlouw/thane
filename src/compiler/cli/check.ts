/**
 * `thane check`: everything a build reports, without the build.
 *
 * The type check, the lint rules and the template compiler run as the plugins a build runs, over the files the
 * entry reaches, so a check finds what a build of the same sources would. esbuild writes nothing, no file is
 * copied and no page is made. What the plugins report is collected in place of printed, and returned once, in
 * the order of the files: `thane check` prints it as text, or with `--json` as one object on a line each.
 */
import { build, type Message } from 'esbuild';
import path from 'node:path';
import ts from 'typescript';
import type { BuildConfig } from './types.js';
import type { Diagnostic } from '../types.js';
import { displayPath, reportedCount } from '../errors.js';
import { BROWSER_TARGETS, logger } from '../utils/index.js';
import { TSCTypeCheckerPlugin, TypesEndPlugin } from '../plugins/tsc-type-checker/tsc-type-checker.js';
import { ComponentPrecompilerPlugin } from '../plugins/component-precompiler/component-precompiler.js';
import { ThaneLinterPlugin } from '../plugins/thane-linter/thane-linter.js';
import { GlobalCSSBundlerPlugin } from '../plugins/global-css-bundler/global-css-bundler.js';
import { buildDefines, lineAsWritten, prepareBuild } from './build.js';

/** The code of an error that is the bundler's own: an import that does not resolve, a file it cannot read */
const BUILD_ERROR = 'BUILD';

/** A diagnostic as `thane check` gives it: one object, with every key, for a tool to read */
export interface CheckDiagnostic {
  /** `THANE417`, a type error's `TS2322`, or `BUILD` for an error of the bundler's own */
  code: string;
  severity: 'error' | 'warning';
  /** From the working directory, with forward slashes; null when the diagnostic is about no file */
  file: string | null;
  /** Both count from 1; null when the diagnostic is about the file as a whole */
  line: number | null;
  column: number | null;
  /** What is wrong */
  message: string;
  /** What to write instead, and the page that documents the code: null for a type error and a bundler's */
  fix: string | null;
  docs: string | null;
}

const ofDiagnostic = ({ code, severity, message, fix, docs, location }: Diagnostic): CheckDiagnostic => ({
  code,
  severity: severity === 'warning' ? 'warning' : 'error',
  file: location ? displayPath(location.file) : null,
  line: location && location.line > 0 ? location.line : null,
  column: location && location.line > 0 ? location.column : null,
  message,
  fix,
  docs,
});

const ofTypeError = (error: ts.Diagnostic): CheckDiagnostic => {
  const at =
    error.file && error.start !== undefined ? error.file.getLineAndCharacterOfPosition(error.start) : undefined;
  return {
    code: `TS${error.code}`,
    severity: error.category === ts.DiagnosticCategory.Warning ? 'warning' : 'error',
    file: error.file ? displayPath(error.file.fileName) : null,
    line: at ? at.line + 1 : null,
    column: at ? at.character + 1 : null,
    message: ts.flattenDiagnosticMessageText(error.messageText, '\n'),
    fix: null,
    docs: null,
  };
};

const ofBuildError = ({ text, location }: Message): CheckDiagnostic => {
  const file = location ? path.resolve(location.file) : null;
  const located = location !== null && location.line > 0;
  return {
    code: BUILD_ERROR,
    severity: 'error',
    file: file === null ? null : displayPath(file),
    line: located ? (lineAsWritten(file!, location.lineText) ?? location.line) : null,
    column: located ? location.column + 1 : null, // esbuild's columns start at 0
    message: text,
    fix: null,
    docs: null,
  };
};

/** By file, then by where in the file; what is about no file comes first */
const inOrder = (a: CheckDiagnostic, b: CheckDiagnostic): number =>
  (a.file ?? '').localeCompare(b.file ?? '') ||
  (a.line ?? 0) - (b.line ?? 0) ||
  (a.column ?? 0) - (b.column ?? 0) ||
  a.code.localeCompare(b.code);

/** Every diagnostic a build of `config` would report, an error or a warning, without building */
export async function runCheck(config: BuildConfig): Promise<CheckDiagnostic[]> {
  const { projectRoot, buildContext, types } = await prepareBuild(config);
  // A file with an error does not end the check: the files it imports are read too
  buildContext.keepGoing = true;
  const found: CheckDiagnostic[] = [];
  // What the linter and the compiler report, which a build prints as they find it
  logger.collect((diagnostic) => {
    if (diagnostic.severity !== 'info') found.push(ofDiagnostic(diagnostic));
  });
  try {
    await build({
      absWorkingDir: process.cwd(),
      entryPoints: config.entryPoints,
      bundle: true,
      platform: 'browser',
      target: config.target.length > 0 ? config.target : [...BROWSER_TARGETS],
      outdir: config.outDir,
      splitting: config.splitting,
      format: 'esm',
      define: buildDefines(config),
      logLevel: 'silent',
      write: false,
      plugins: [
        TSCTypeCheckerPlugin({
          projectRoot,
          types,
          severities: config.lint,
          // A check never stops at the types: what they say is shown with the rest
          collect: ({ own, config: unread, typeErrors }) => {
            if (unread) found.push(ofDiagnostic(unread));
            found.push(...own.map(ofDiagnostic), ...typeErrors.map(ofTypeError));
          },
        }),
        ThaneLinterPlugin({ severities: config.lint, types, keepGoing: true }),
        ComponentPrecompilerPlugin(buildContext),
        GlobalCSSBundlerPlugin({ selectorMap: () => buildContext.selectorMap }),
        TypesEndPlugin(types),
      ],
    });
  } catch (error) {
    const errors = (error as { errors?: Message[] }).errors;
    if (!Array.isArray(errors)) throw error;
    // What is left is the bundler's own. It is new unless the type check reported the same line (an import
    // that does not resolve is an error of both)
    for (const message of errors) {
      if (reportedCount(message.detail) !== null) continue;
      const own = ofBuildError(message);
      const typed = found.some((other) => other.file !== null && other.file === own.file && other.line === own.line);
      if (!typed) found.push(own);
    }
  } finally {
    logger.collect(null);
  }
  return found.sort(inOrder);
}

/** Each diagnostic in the layout a build prints, without the lines that say how the check ended */
export const formatDiagnostics = (diagnostics: readonly CheckDiagnostic[]): string[] =>
  diagnostics.map(({ code, severity, file, line, column, message, fix, docs }) => {
    const where = file === null ? '' : `${file}${line === null ? '' : `:${line}:${column}`} - `;
    return (
      `${where}${severity} ${code}: ${message}` + (fix ? `\n  fix: ${fix}` : '') + (docs ? `\n  docs: ${docs}` : '')
    );
  });

/**
 * A check's diagnostics as text: each in the layout a build prints (`file:line:column - error CODE: message`,
 * then the fix and the docs when it has them), and one line that says how the check ended. A check without an
 * error ends with `Check passed.`, whether or not it has warnings: their count is the line before it.
 */
export const formatCheck = (diagnostics: readonly CheckDiagnostic[]): string => {
  const count = (severity: CheckDiagnostic['severity']): number =>
    diagnostics.filter((diagnostic) => diagnostic.severity === severity).length;
  const counted = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
  const lines = formatDiagnostics(diagnostics);
  const errors = count('error');
  const warnings = count('warning');
  const ending =
    errors > 0
      ? [`Check failed with ${counted(errors, 'error')}${warnings > 0 ? ` and ${counted(warnings, 'warning')}` : ''}.`]
      : [...(warnings > 0 ? [`${counted(warnings, 'warning')}.`] : []), 'Check passed.'];
  return [...lines, ...ending].join('\n');
};
