/**
 * THANE427 — plain-read-in-async-computed
 *
 * `user()` is the value an async computed has now: `undefined` until its first run has ended, and the last value
 * that loaded while a later run is in flight. In the function of another async computed that is not what is
 * wanted: the second one would start from a value that is not there yet, or from the one before.
 *
 *   const team = computed(async (signal) => api.team(user()?.teamId, signal));      // ❌ no id on the first run
 *
 *   const team = computed(async (signal) => {
 *     const { teamId } = await user.load();                                         // ✅ waits for the run in flight
 *     return api.team(teamId, signal);
 *   });
 *
 * `await user.load()` waits for `user`, gives its value, and rejects when `user` fails, so `team` fails with it.
 * It follows `user` as a read does: when `user` runs again, so does `team`.
 *
 * Reported for a read, `user()`, of an async computed in the function `computed()` is given, when that is an async
 * computed too. `user.loading()` and `user.error()` are read as they are. An async computed is one the file
 * declares with `computed(async …)`, or one the build's type check knows for one.
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { createReporter, declaredSignal } from './lint-utils.js';
import { bare, functionGivenTo, isAsync, namedComputed, type FunctionWritten } from './async-utils.js';

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.PLAIN_READ_IN_ASYNC_COMPUTED, 'error');
  const text = (node: ts.Node): string => node.getText(sourceFile);

  const isAsyncComputed = (callee: ts.Expression): boolean => {
    const kind = types.kindAt(filePath, callee.getStart(sourceFile), callee.end);
    if (kind !== 'unknown') return kind === 'async-computed';
    const called = bare(callee);
    return ts.isIdentifier(called) && declaredSignal(called) === 'async-computed';
  };

  const checkFunction = (fn: FunctionWritten): void => {
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.arguments.length === 0 && isAsyncComputed(node.expression)) {
        const read = snippet(text(bare(node.expression)), 20);
        report(
          node,
          `\`${read}()\` in ${namedComputed(fn)} does not wait for \`${read}\`: it is \`undefined\` until that has loaded.`,
          `Wait for it: \`await ${read}.load()\`, which gives its value, and fails when \`${read}\` fails.`,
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

export const plainReadInAsyncComputed: LintRuleDefinition = {
  meta: {
    code: ErrorCode.PLAIN_READ_IN_ASYNC_COMPUTED,
    name: 'plain-read-in-async-computed',
    severity: 'error',
    description: 'One async computed reads another with await other.load(), which waits for it.',
  },
  check,
};
