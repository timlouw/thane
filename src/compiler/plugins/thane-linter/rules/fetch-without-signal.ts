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
 * The load of a page is given one too, which is aborted when the visitor goes elsewhere before the page shows:
 * `definePage('/users/:id', async ({ params }, signal) => …, ({ data }) => …)`.
 *
 * A warning: the value is right either way, since the answer of an overtaken run is dropped. Reported for a call
 * of `fetch` in the function `computed()` is given, when that is an async computed, or in the load written in a
 * page's call, with no second argument or with options written there that have no `signal`. Options that come from somewhere else (a variable, a spread)
 * may hold one, and are not reported.
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import { bare, isWrittenFunction, pageLoad, propertyName, type WrittenFunction } from '../../../utils/ast-utils.js';
import { lintRule } from './lint-utils.js';
import { asyncDerivationIn, madeWith } from './async-utils.js';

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
  return !options.properties.some((property) => ts.isSpreadAssignment(property) || propertyName(property) === 'signal');
};

/** The load written in the call of a page */
const loadIn = (node: ts.Node): WrittenFunction | undefined => {
  const load = ts.isCallExpression(node) ? pageLoad(node) : undefined;
  return load && isWrittenFunction(bare(load)) ? (bare(load) as WrittenFunction) : undefined;
};

export const fetchWithoutSignal = lintRule(
  ErrorCode.FETCH_WITHOUT_SIGNAL,
  'warning',
  ({ sourceFile, text, kindOf, report }) => {
    const visit = (node: ts.Node): void => {
      const load = loadIn(node);
      const fn = load ?? asyncDerivationIn(node, { kindOf });
      const visitRun = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && isFetch(node.expression) && withoutSignal(node)) {
          const fetched = `\`${snippet(text(node), 36)}\``;
          report(
            node,
            load
              ? `${fetched} in the load of a page is not given its \`signal\`: the request goes on when the visitor has gone elsewhere.`
              : `${fetched} in ${madeWith(fn!, 24, 'async computed')} is not given the run's \`signal\`: an overtaken run's request goes on.`,
            load
              ? 'Take the signal and pass it on: `async (route, signal) => … fetch(url, { signal }) …`.'
              : 'Take the signal and pass it on: `computed(async (signal) => … fetch(url, { signal }) …)`.',
          );
        }
        node.forEachChild(visitRun);
      };
      if (fn) visitRun(fn.body);
      node.forEachChild(visit);
    };
    visit(sourceFile);
  },
);
