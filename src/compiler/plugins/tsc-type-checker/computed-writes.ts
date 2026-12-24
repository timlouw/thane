/**
 * THANE419 — no-write-to-computed
 *
 * A computed is worked out from the signals it reads. It has no value of its own to set, so a call with an
 * argument writes nothing:
 *
 *   const n = signal(1);
 *   const dbl = computed(() => n() * 2);
 *
 *   dbl(5);   // ❌ `dbl` is still `n() * 2`
 *   n(5);     // ✅
 *
 * The type check finds the call, in any file: a `ReadonlySignal` takes no argument, which it reports as
 * `TS2554: Expected 0 arguments, but got 1`. That says nothing of signals, and it does not fail a build. This
 * turns the type check's diagnostic into the build's own, at the same call: it says what the name is and what
 * to write instead, and it fails the build as a lint rule does. The type check's own is left out, so the call is
 * reported once. No call is looked for a second time.
 */

import * as ts from 'typescript/ast';
import type { Diagnostic as TypeDiagnostic } from 'typescript/sync';
import type { Diagnostic } from '../../types.js';
import { ErrorCode, createDiagnostic, snippet } from '../../errors.js';
import { isReadonlyKind, type TypeSource } from '../../utils/callee-kinds.js';

/** "Expected {0} arguments, but got {1}." */
const ARGUMENT_COUNT = 2554;

/** The innermost call that has an argument starting at `start`, where the type check reports arguments it refuses */
const callWithArgumentAt = (sourceFile: ts.SourceFile, start: number): ts.CallExpression | undefined => {
  let found: ts.CallExpression | undefined;
  const visit = (node: ts.Node): void => {
    if (node.pos > start || node.end <= start) return;
    if (ts.isCallExpression(node) && node.arguments.some((argument) => argument.getStart(sourceFile) === start)) {
      found = node;
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return found;
};

/** The names a sentence lists, each quoted: "`a`", "`a`, `b`" */
const quoted = (names: readonly string[]): string => names.map((name) => `\`${snippet(name, 24)}\``).join(', ');

/**
 * The build's diagnostic for a diagnostic of the type check, located in the source as written (`asWritten` gives
 * its parse), that refuses the arguments of a call of a read-only signal; undefined for any other.
 */
export const writeToComputed = (
  diagnostic: TypeDiagnostic,
  types: TypeSource,
  asWritten: (fileName: string) => ts.SourceFile | undefined,
): Diagnostic | undefined => {
  if (diagnostic.code !== ARGUMENT_COUNT || !diagnostic.fileName) return undefined;
  const file = asWritten(diagnostic.fileName);
  if (!file) return undefined;
  const start = diagnostic.pos;
  const call = callWithArgumentAt(file, start);
  if (!call) return undefined;
  const callee = call.expression;
  const from = callee.getStart(file);
  if (!isReadonlyKind(types.kindAt(file.fileName, from, callee.end))) return undefined;

  const name = snippet(callee.getText(file), 40);
  const { line, character } = file.getLineAndCharacterOfPosition(call.getStart(file));
  const location = { file: file.fileName, line: line + 1, column: character + 1 };
  const reads = types.computedReads(file.fileName, from, callee.end);

  // A read-only signal that is not declared with `computed()`: a module exposes it, or a parent passes it
  if (!reads) {
    return createDiagnostic(
      'error',
      ErrorCode.NO_WRITE_TO_COMPUTED,
      `\`${name}\` is a read-only signal and cannot be written.`,
      'Write the signal behind it where that one is declared, or call what its owner exports to change it.',
      location,
    );
  }
  const shown = quoted(reads.slice(0, 4)) + (reads.length > 4 ? ', …' : '');
  return createDiagnostic(
    'error',
    ErrorCode.NO_WRITE_TO_COMPUTED,
    `\`${name}\` is a computed and cannot be written.`,
    reads.length === 0
      ? 'Write a signal it is worked out from instead.'
      : reads.length === 1
        ? `Write the signal it reads (${shown}) instead.`
        : `Write one of the signals it reads (${shown}) instead.`,
    location,
  );
};
