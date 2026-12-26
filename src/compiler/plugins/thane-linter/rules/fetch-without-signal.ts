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
 * page's call, with no second argument or with options written there that have no `signal`. Options that come from
 * somewhere else (a variable, a spread) may hold one, and are not reported.
 *
 * A function that the run calls is followed one call deep, into another file of the app too: `await getUser(id())` is
 * reported where `getUser` asks for it without a `signal`. Not one that keeps what it asked for to give it again, whose
 * request is not this run's alone.
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import { bare, isWrittenFunction, pageLoad, propertyName } from '../../../utils/ast-utils.js';
import type { DeclaredFunction } from '../../../utils/callee-kinds.js';
import { declaredFunction, lintRule } from './lint-utils.js';
import { asyncDerivationIn, calledFunctions, findIn, keepsWhatItMakes, madeBy } from './async-utils.js';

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

/** Whether a node is a `fetch` that is seen to have no `signal`: no options, or options written there without one */
const isWithoutSignal = (node: ts.Node): node is ts.CallExpression => {
  if (!ts.isCallExpression(node) || !isFetch(node.expression)) return false;
  const options = node.arguments[1] && bare(node.arguments[1]);
  if (!options) return node.arguments.length === 1;
  if (!ts.isObjectLiteralExpression(options)) return false;
  return !options.properties.some((property) => ts.isSpreadAssignment(property) || propertyName(property) === 'signal');
};

/** The load that the call of a page is given, there or by its name */
const loadIn = (node: ts.Node): DeclaredFunction | undefined => {
  const given = ts.isCallExpression(node) ? pageLoad(node) : undefined;
  const load = given && bare(given);
  if (!load || isWrittenFunction(load)) return load;
  return ts.isIdentifier(load) ? declaredFunction(load) : undefined;
};

export const fetchWithoutSignal = lintRule(ErrorCode.FETCH_WITHOUT_SIGNAL, 'warning', ({ report, ...file }) => {
  const { sourceFile, text, kindOf } = file;
  const { functionOf } = calledFunctions(file);
  const checkRun = (body: ts.Node, made: ts.Node, load: boolean): void => {
    const where = load ? 'the load of a page' : madeBy(made, 24, 'async computed');
    const goesOn = load
      ? 'is not given its `signal`: the request goes on when the visitor has gone elsewhere'
      : "is not given the run's `signal`: an overtaken run's request goes on";
    const run = load ? 'async (route, signal) => … ' : 'computed(async (signal) => … ';
    const visitRun = (node: ts.Node): void => {
      if (isWithoutSignal(node)) {
        report(
          node,
          `\`${snippet(text(node), 36)}\` in ${where} ${goesOn}.`,
          `Take the signal and pass it on: \`${run}fetch(url, { signal }) …${load ? '' : ')'}\`.`,
        );
      } else if (ts.isCallExpression(node)) {
        const called = functionOf(node.expression);
        if (called && !keepsWhatItMakes(called) && findIn(called, isWithoutSignal)) {
          const name = snippet(text(node.expression), 20);
          report(
            node,
            `The \`fetch\` of \`${name}()\` in ${where} ${goesOn}.`,
            `Take the signal and hand it on: \`${run}${name}(…, signal) …${load ? '' : ')'}\`, and \`fetch(url, { signal })\` there.`,
          );
        }
      }
      node.forEachChild(visitRun);
    };
    visitRun(body);
  };

  const visit = (node: ts.Node): void => {
    const load = loadIn(node);
    const body = (load ?? asyncDerivationIn(node, { kindOf }))?.body;
    if (body) checkRun(body, node, !!load);
    node.forEachChild(visit);
  };
  visit(sourceFile);
});
