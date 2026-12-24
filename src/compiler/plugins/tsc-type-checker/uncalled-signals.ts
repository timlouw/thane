/**
 * THANE414 (no-uncalled-signal), where the type check finds it.
 *
 * A template that is given a signal without its call (`${count}`, `class=${theme}`, `when(open, …)`,
 * `repeat(items, …)`) does not type-check: a signal is a function, and a function is no text, no attribute
 * value, no condition and no list. TypeScript says so in its own words,
 *
 *   error TS1360: Type 'Signal<string>' does not satisfy the expected type 'ThaneContent'.
 *   error TS2345: Argument of type 'Signal<boolean>' is not assignable to parameter of type 'never'.
 *
 * which name neither the mistake nor the call that mends it. The build reports the signal in that error's
 * place, with the rule's own words (thane-linter/rules/no-uncalled-signal.ts): whatever the type check knows
 * for a signal, so a store's, a member of an object and a signal prop are reported like one the file declares.
 * The type error is left out, and so is one inside the `when()` or the `repeat()` whose first argument is
 * reported, which comes from that argument (a row's item has no type while its list is a function). What is
 * reported here is noted in the build's types, and the lint rule leaves it out.
 */

import type * as ts from 'typescript/ast';
import type { Diagnostic as TypeDiagnostic } from 'typescript/sync';
import type { Diagnostic } from '../../types.js';
import { ErrorCode, createDiagnostic, type LintSeverities } from '../../errors.js';
import type { TypeSource } from '../../utils/callee-kinds.js';
import {
  isAsyncComputed,
  isDeclaredSignal,
  isSignalByType,
  uncalledSignals,
  type UncalledSignal,
} from '../thane-linter/rules/no-uncalled-signal.js';

export interface UncalledSignalErrors {
  /**
   * The build's diagnostic for a diagnostic of the type check, located in the source as written, that is about
   * a signal a template is given without its call; undefined for any other.
   */
  at(diagnostic: TypeDiagnostic): Diagnostic | undefined;
  /** Whether a diagnostic of the type check comes from a signal that `at` has reported */
  follows(diagnostic: TypeDiagnostic): boolean;
}

/**
 * The uncalled signals of one type check, whose sources as written `asWritten` gives. With THANE414 turned off, the
 * type errors stay as TypeScript words them.
 */
export const uncalledSignalErrors = (
  types: TypeSource,
  asWritten: (fileName: string) => ts.SourceFile | undefined,
  severities: LintSeverities | undefined,
): UncalledSignalErrors => {
  const off = severities?.[ErrorCode.NO_UNCALLED_SIGNAL] === 'off';
  const sites = new Map<ts.SourceFile, UncalledSignal[]>();
  const reported = new Map<ts.SourceFile, UncalledSignal[]>();

  /** The places where the file's templates are given a signal that TypeScript has an error for: all but an event's */
  const sitesOf = (file: ts.SourceFile): UncalledSignal[] => {
    let found = sites.get(file);
    if (!found) {
      const byType = isSignalByType(file, file.fileName, types);
      found = uncalledSignals(
        file,
        (node) => isDeclaredSignal(node) || byType(node),
        isAsyncComputed(file, file.fileName, types),
      ).filter((site) => site.position !== 'event');
      sites.set(file, found);
    }
    return found;
  };

  return {
    at({ fileName, pos: start }) {
      const file = off || !fileName ? undefined : asWritten(fileName);
      if (!file) return undefined;
      const site = sitesOf(file).find((candidate) => candidate.start === start);
      const known = reported.get(file) ?? [];
      if (!site || known.includes(site)) return undefined;
      reported.set(file, [...known, site]);
      types.reportUncalled(file.fileName, site.start);
      const { line, character } = file.getLineAndCharacterOfPosition(site.node.getStart(file));
      return createDiagnostic('error', ErrorCode.NO_UNCALLED_SIGNAL, site.message, site.fix, {
        file: file.fileName,
        line: line + 1,
        column: character + 1,
      });
    },
    follows({ fileName, pos: start }) {
      const file = fileName ? asWritten(fileName) : undefined;
      if (!file) return false;
      return (reported.get(file) ?? []).some(
        (site) => site.start === start || (!!site.call && site.call.getStart(file) <= start && start < site.call.end),
      );
    },
  };
};
