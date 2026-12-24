/**
 * THANE424 — fetch-without-signal
 *
 * When a signal an async computed read has changed, the run in flight is overtaken: its result is dropped, and
 * the `signal` the function was given is aborted. A `fetch` that was passed that signal is cancelled with it. One
 * that was not goes on to the end, for an answer nothing will read.
 *
 *   const user = computed(async () => {
 *     const response = await fetch(`/api/users/${id()}`);               // ⚠ goes on after `id` has changed
 *     return response.json();
 *   });
 *
 *   const user = computed(async (signal) => {
 *     const response = await fetch(`/api/users/${id()}`, { signal });   // ✅ cancelled with its run
 *     return response.json();
 *   });
 *
 * A warning: the value is right either way, since the answer of an overtaken run is dropped. Reported for a call
 * of `fetch` in the function `computed()` is given, when that is an async computed, with no second argument or
 * with options written there that have no `signal`. Options that come from somewhere else (a variable, a spread)
 * may hold one, and are not reported.
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { createReporter } from './lint-utils.js';
import { bare, functionGivenTo, isAsync, namedComputed, type FunctionWritten } from './async-utils.js';

/** What `fetch` is a member of where it is not called by its own name */
const GLOBALS = new Set(['window', 'globalThis', 'self']);

const isFetch = (callee: ts.Expression): boolean => {
  const called = bare(callee);
  return (
    (ts.isIdentifier(called) && called.text === 'fetch') ||
    (ts.isPropertyAccessExpression(called) &&
      called.name.text === 'fetch' &&
      ts.isIdentifier(called.expression) &&
      GLOBALS.has(called.expression.text))
  );
};

/** Whether a `fetch` call is seen to have no `signal`: no options, or options written in the call without one */
const withoutSignal = (call: ts.CallExpression): boolean => {
  const options = call.arguments[1] && bare(call.arguments[1]);
  if (!options) return call.arguments.length === 1;
  if (!ts.isObjectLiteralExpression(options)) return false;
  return !options.properties.some(
    (property) =>
      ts.isSpreadAssignment(property) ||
      (!!property.name &&
        (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
        property.name.text === 'signal'),
  );
};

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.FETCH_WITHOUT_SIGNAL, 'warning');
  const text = (node: ts.Node): string => node.getText(sourceFile);

  const checkFunction = (fn: FunctionWritten): void => {
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && isFetch(node.expression) && withoutSignal(node)) {
        report(
          node,
          `\`${snippet(text(node), 36)}\` in ${namedComputed(fn)} is not given the run's \`signal\`: an overtaken run's request goes on.`,
          'Take the signal and pass it on: `computed(async (signal) => … fetch(url, { signal }) …)`.',
        );
      }
      node.forEachChild(visit);
    };
    visit(fn.body);
  };

  const visit = (node: ts.Node): void => {
    const fn = functionGivenTo(node, 'computed');
    if (fn && (isAsync(fn) || types.kindAt(filePath, node.getStart(sourceFile), node.end) === 'async-computed')) {
      checkFunction(fn);
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return diagnostics;
};

export const fetchWithoutSignal: LintRuleDefinition = {
  meta: {
    code: ErrorCode.FETCH_WITHOUT_SIGNAL,
    name: 'fetch-without-signal',
    severity: 'warning',
    description: "A fetch in an async computed is given the run's signal, so an overtaken run's request is cancelled.",
  },
  check,
};
