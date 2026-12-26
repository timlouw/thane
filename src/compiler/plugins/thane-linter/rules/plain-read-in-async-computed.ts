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
import { ErrorCode, snippet } from '../../../errors.js';
import { bare } from '../../../utils/ast-utils.js';
import { lintRule } from './lint-utils.js';
import { asyncDerivationIn, madeBy } from './async-utils.js';

export const plainReadInAsyncComputed = lintRule(
  ErrorCode.PLAIN_READ_IN_ASYNC_COMPUTED,
  'error',
  ({ sourceFile, text, kindOf, report }) => {
    const visit = (made: ts.Node): void => {
      const body = asyncDerivationIn(made, { kindOf })?.body;
      const visitRun = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && node.arguments.length === 0 && kindOf(node.expression) === 'async-computed') {
          const read = snippet(text(bare(node.expression)), 20);
          report(
            node,
            `\`${read}()\` in ${madeBy(made, 24, 'async computed')} does not wait for \`${read}\`: it is \`undefined\` until that has loaded.`,
            `Wait for it: \`await ${read}.load()\`, which gives its value, and fails when \`${read}\` fails.`,
          );
        }
        node.forEachChild(visitRun);
      };
      if (body) visitRun(body);
      made.forEachChild(visit);
    };
    visit(sourceFile);
  },
);
