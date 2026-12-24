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
import { ErrorCode, snippet } from '../../../errors.js';
import { bare, isFunctionCall, isWrittenFunction } from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { lintRule } from './lint-utils.js';

export const asyncComputedByName = lintRule(
  ErrorCode.ASYNC_COMPUTED_BY_NAME,
  'warning',
  ({ sourceFile, text, kindOf, report }) => {
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && isFunctionCall(node, FN.COMPUTED) && kindOf(node) === 'async-computed') {
        const given = node.arguments[0] && bare(node.arguments[0]);
        if (given && !isWrittenFunction(given)) {
          report(
            given,
            `\`${snippet(text(given), 40)}\` is given to \`computed\` by name, so the signals it reads after an \`await\` are not followed.`,
            'Write its body in the call, `computed(async (signal) => …)`, where the build follows it across each `await`.',
          );
        }
      }
      node.forEachChild(visit);
    };

    visit(sourceFile);
  },
);
