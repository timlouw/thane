/**
 * Error handling utilities for the Thane compiler
 */

import { relative } from 'node:path';
import type { PartialMessage } from './bundler.js';
import type { Diagnostic, DiagnosticSeverity, SourceLocation } from './types.js';

/**
 * Error codes for different compiler issues
 */
export enum ErrorCode {
  // Parse errors
  FOREIGN_NAME = 'THANE006',
  REPEAT_ROW_ROOT = 'THANE007',
  // THANE008 (a conditional on a row's root element) is retired and not reused: a `when()` goes in content, and
  // one that is a row's whole content is THANE007
  TEMPLATE_STRUCTURE = 'THANE009',
  REPEAT_ARGUMENTS = 'THANE010',
  REPEAT_EMPTY_TEMPLATE_SHAPE = 'THANE011',
  BINDING_NAME_COLLISION = 'THANE012',
  SHARED_SELECTOR = 'THANE013',
  WHEN_ARGUMENTS = 'THANE014',
  EVENT_MODIFIER = 'THANE015',
  TAG_VALUE = 'THANE016',
  DIRECTIVE_ATTRIBUTE = 'THANE017',
  MAYBE_MISSING_SIGNAL = 'THANE018',

  // Build errors
  FILE_NOT_FOUND = 'THANE200',
  PLUGIN_ERROR = 'THANE202',
  UNCHECKED_SOURCE = 'THANE203',

  // Lint rules
  NO_DEFAULT_EXPORT_COMPONENT = 'THANE400',
  // THANE401 (component-property-order) is retired and not reused: the order of a component's properties
  // never mattered to the compiler
  // THANE402 (lifecycle-arrow-function) is retired and not reused: a hook may be written in any form
  REQUIRE_CONST_TAGGED_TEMPLATES = 'THANE403',
  NO_NESTED_HTML_TAGS = 'THANE404',
  NO_CONDITIONAL_TEMPLATE_INIT = 'THANE405',
  // THANE406 (no-element-id) is retired and not reused
  // THANE407 (single-component-per-file) is retired and not reused
  COMPONENT_CONST_DECLARATION = 'THANE408',
  NO_ALIASED_COMPONENT_EXPORT = 'THANE409',
  // THANE410 (no-cross-file-html-template) is retired and not reused
  DUPLICATE_MOUNT_TARGET = 'THANE411',
  SINGLE_RETURN_OBJECT = 'THANE412',
  NO_ALIASED_THANE_IMPORT = 'THANE413',
  NO_UNCALLED_SIGNAL = 'THANE414',
  NO_UNKNOWN_COMPONENT_KEY = 'THANE415',
  // THANE416 (no-signal-snapshot-prop) is retired and not reused: a child's prop that reads a signal stays live
  NO_SNAPSHOT_IN_TEMPLATE = 'THANE417',
  NO_WRITE_IN_COMPUTED = 'THANE418',
  NO_WRITE_TO_COMPUTED = 'THANE419',
  UNHANDLED_ASYNC_FAILURE = 'THANE420',
  UNHANDLED_ACTION_FAILURE = 'THANE421',
  STALE_WRITE_AFTER_AWAIT = 'THANE422',
  ASYNC_WRITE_OUTSIDE_ACTION = 'THANE423',
  FETCH_WITHOUT_SIGNAL = 'THANE424',
  // The compiler's own, as it rewrites an action's function: an optimistic value given outside one
  OPTIMISTIC_OUTSIDE_ACTION = 'THANE425',
  // The compiler's own, as it rewrites an async computed: a stream in one, which has one value for a run
  ASYNC_COMPUTED_STREAM = 'THANE426',
  PLAIN_READ_IN_ASYNC_COMPUTED = 'THANE427',
  NO_RETURNED_CLEANUP = 'THANE428',
  ASYNC_COMPUTED_BY_NAME = 'THANE429',
  OPTIMISTIC_READS_ITS_COMPUTED = 'THANE430',
  COMPUTED_READS_LATER_DECLARATION = 'THANE431',
  NO_SIGNAL_IN_COMPUTED = 'THANE432',
  VALUE_AS_TEXT = 'THANE433',
  NO_CHANGE_IN_PLACE = 'THANE434',
  NO_ENDLESS_EFFECT = 'THANE435',
  LOAD_IN_ACTION = 'THANE436',
  // The type check's: a link to a path that no route has
  NO_DEAD_LINK = 'THANE437',
  // The linter's, which reads the stylesheets too: a component's element by something else than its name or `:host`
  COMPONENT_SELECTOR = 'THANE438',
}

/** What `lint` in thane.config.json sets a code to: left out, or reported as a warning or an error */
export type LintSeverity = 'off' | 'warning' | 'error';

/** The severities thane.config.json's `lint` sets, by code */
export type LintSeverities = Readonly<Record<string, LintSeverity>>;

/** The diagnostic with the severity `lint` gives its code, or null when `lint` turns the code off */
export const withConfiguredSeverity = (
  diagnostic: Diagnostic,
  severities: LintSeverities | undefined,
): Diagnostic | null => {
  const severity = severities?.[diagnostic.code];
  if (severity === 'off') return null;
  return severity ? { ...diagnostic, severity } : diagnostic;
};

/** The page with an entry for every code, each under an anchor of the code's own name (`#thane403`) */
const DOCS_PAGE = 'https://github.com/timlouw/thane/blob/master/docs/lint-rules.md';

/** Where a code is documented */
export const docsFor = (code: string): string => `${DOCS_PAGE}#${code.toLowerCase()}`;

/** What a diagnostic for a fault of the compiler's own says to do */
export const REPORT_IT =
  'This is a bug in Thane: report it with the template at https://github.com/timlouw/thane/issues.';

/**
 * Source text as a diagnostic quotes it: on one line, and cut to `max` characters, so that a sentence that
 * quotes what the developer wrote stays one sentence.
 */
export const snippet = (text: string, max = 48): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

/**
 * A diagnostic: what is wrong (`message`) and what to write instead (`fix`), one sentence each, under the
 * code that names the rule.
 */
export function createDiagnostic(
  severity: DiagnosticSeverity,
  code: string,
  message: string,
  fix: string,
  location?: SourceLocation,
): Diagnostic {
  return { severity, code, message, fix, docs: docsFor(code), location };
}

/**
 * An error in a template, thrown where the compiler finds it; the build reports it as a diagnostic. `near` is
 * the text of the template the error is about (an attribute's name, an expression), when the site has it, and
 * `position` its offset in the file, when the site has a node. The error is located by `position`, else where
 * `near` is written, else at the start of its template.
 */
export class TemplateError extends Error {
  position?: number;
  location?: SourceLocation;
  /** The errors found with this one, which one throw reports together */
  private others: readonly TemplateError[] = [];

  /** Several errors as the one that is thrown: the first, which holds the others */
  static together(errors: readonly TemplateError[]): TemplateError {
    const [first, ...others] = new Set(errors.flatMap((error) => error.all()));
    first!.others = others;
    return first!;
  }

  /** The error, and those it was thrown with */
  all(): TemplateError[] {
    return [this, ...this.others];
  }

  constructor(
    readonly code: ErrorCode,
    readonly problem: string,
    readonly fix: string,
    readonly near?: string,
  ) {
    super(`${code}: ${problem} ${fix}`);
    this.name = 'TemplateError';
  }

  /** The error located at an offset of its file */
  at(position: number): this {
    this.position = position;
    return this;
  }

  /** The error's offset as a line and a column of `file`, once it has an offset */
  locatedIn(
    file: string,
    source: { getLineAndCharacterOfPosition(position: number): { line: number; character: number } },
  ): this {
    if (this.position !== undefined && !this.location) {
      const { line, character } = source.getLineAndCharacterOfPosition(this.position);
      this.location = { file, line: line + 1, column: character + 1 };
    }
    return this;
  }

  toDiagnostic(file: string): Diagnostic {
    return createDiagnostic('error', this.code, this.problem, this.fix, this.location ?? { file, line: 0, column: 0 });
  }
}

/** A file as a diagnostic names it: from the working directory when it is inside it, with forward slashes */
export const displayPath = (file: string): string => {
  const fromCwd = relative(process.cwd(), file);
  const inside = fromCwd !== '' && !fromCwd.startsWith('..') && !/^[A-Za-z]:/.test(fromCwd);
  return (inside ? fromCwd : file).replaceAll('\\', '/');
};

/**
 * A diagnostic as it is printed, in the layout `tsc` uses and tools read: where and what on the first line,
 * then what to write instead, then the page that documents the code.
 *
 *     src/pages/home.ts:12:9 - error THANE403: `header` holds an `html` template and is declared with `let`.
 *       fix: Declare it with `const`.
 *       docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane403
 */
export function formatDiagnostic(diagnostic: Diagnostic): string {
  const { severity, code, message, fix, docs, location } = diagnostic;
  const where = location
    ? `${displayPath(location.file)}${location.line > 0 ? `:${location.line}:${location.column}` : ''} - `
    : '';
  return `${where}${severity} ${code}: ${message}\n  fix: ${fix}\n  docs: ${docs}`;
}

/**
 * A failure that has been printed: its diagnostics, or one line that says what failed. Whoever catches it adds
 * nothing (the CLI exits with 1). `count` is the number of errors it stands for.
 */
export class ReportedFailure extends Error {
  constructor(
    message: string,
    readonly count = 1,
  ) {
    super(message);
    this.name = 'ReportedFailure';
  }
}

/** What a build message carries in `detail` when the compiler has printed it as a diagnostic already */
const REPORTED = { reported: true } as const;

/**
 * The number of errors a failed build's message stands for when the compiler has printed them itself (a
 * diagnostic a plugin returned, a failed type check), and null for a message that nothing has printed yet.
 */
export const reportedCount = (detail: unknown): number | null =>
  detail === REPORTED ? 1 : detail instanceof ReportedFailure ? detail.count : null;

/**
 * A diagnostic as a plugin returns it to the bundler, which lists it in the failed build's error. The plugin
 * has printed it, and `detail` says so.
 */
export const toBuildMessage = ({ code, message, location }: Diagnostic): PartialMessage => ({
  text: `${code}: ${message}`,
  location: location
    ? location.line > 0
      ? { file: location.file, line: location.line, column: location.column - 1 } // a message's columns start at 0
      : { file: location.file }
    : null,
  detail: REPORTED,
});

/**
 * Check if diagnostics contain any errors
 */
export function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === 'error');
}
