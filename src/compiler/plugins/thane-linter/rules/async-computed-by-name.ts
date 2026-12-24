/**
 * THANE429 — async-computed-by-name
 *
 * The build follows an async computed across each `await` by rewriting the function written in the call. A
 * function that is passed by name is declared somewhere else and is not rewritten: the async computed runs it, and
 * follows what it reads up to its first `await` only.
 *
 *   const loadUser = async (signal: AbortSignal) => {
 *     const response = await fetch(`/api/users/${id()}`, { signal });
 *     return api.withTeam(await response.json(), region());     // `region()` is read after an `await`
 *   };
 *   const user = computed(loadUser);                             // ⚠ a change of `region` loads nothing
 *
 *   const user = computed(async (signal) => {                   // ✅ written in the call
 *     const response = await fetch(`/api/users/${id()}`, { signal });
 *     return api.withTeam(await response.json(), region());
 *   });
 *
 * A warning, since a function that reads every signal before its first `await` works as it is. The call is known
 * for an async computed by its type, from the build's type check: without one nothing is reported.
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { createReporter } from './lint-utils.js';

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.ASYNC_COMPUTED_BY_NAME, 'warning');

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'computed') {
      let given = node.arguments[0];
      while (given && ts.isParenthesizedExpression(given)) given = given.expression;
      if (
        given &&
        !ts.isArrowFunction(given) &&
        !ts.isFunctionExpression(given) &&
        types.kindAt(filePath, node.getStart(sourceFile), node.end) === 'async-computed'
      ) {
        report(
          given,
          `\`${snippet(given.getText(sourceFile), 40)}\` is given to \`computed\` by name, so the signals it reads after an \`await\` are not followed.`,
          'Write its body in the call, `computed(async (signal) => …)`, where the build follows it across each `await`.',
        );
      }
    }
    node.forEachChild(visit);
  };

  visit(sourceFile);
  return diagnostics;
};

export const asyncComputedByName: LintRuleDefinition = {
  meta: {
    code: ErrorCode.ASYNC_COMPUTED_BY_NAME,
    name: 'async-computed-by-name',
    severity: 'warning',
    description:
      'An async computed follows the function written in its call across each await, not one passed by name.',
  },
  check,
};
