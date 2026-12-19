/**
 * THANE423 — async-write-outside-action
 *
 * A signal written when a promise settles, by hand, is written whenever that happens. Of two loads the one that
 * answers last wins, whichever was asked for last; a promise that rejects writes nothing, and what was showing
 * "loading" goes on showing it.
 *
 *   onMount: () => {
 *     api.user(id()).then((found) => user(found));          // ❌ in `.then()`
 *   }
 *   const load = async () => {
 *     loading(true);
 *     user(await api.user(id()));                           // ❌ after an `await`
 *     loading(false);                                       // ❌
 *   };
 *
 *   const user = computed(async (signal) => api.user(id(), signal));    // ✅ a value that is loaded
 *   const rename = action(async (name: string) => {                     // ✅ a change the user makes, saved
 *     await api.rename(name);
 *     saved(name);
 *   });
 *
 * Reported for a signal called with an argument:
 * - in a function given to `.then()`, `.catch()` or `.finally()`, and for a signal given to one as its callback,
 *   `.then(user)`;
 * - in an `async` function, where an `await` (or a `for await`) comes before it.
 *
 * Not in the function of an action, nor in a function written inside one: an action may write after an `await`.
 * Not in a `computed`, which writes no signal at all (THANE418). And not what a function inside an `async`
 * function does: a connection's handler, `socket.onmessage = (message) => price(…)`, writes when the connection
 * says so.
 *
 * A signal is one the file declares with `signal(…)`, or one the build's type check knows for a signal. A
 * function of the same file that is called there is followed one call deep (writeIn), and reported at the call:
 * `finish()` after an `await`, where `const finish = () => loading(false)`. A write that a function of another
 * module makes is not seen.
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { FN } from '../../../utils/constants.js';
import { createReporter, declaredFunction } from './lint-utils.js';
import { bare, callAround, isAsync, isThanes, ownNodes, reaches, signalWrites, waits, writeIn } from './async-utils.js';

/** The methods of a promise that are given what runs when it has settled */
const SETTLED = new Set(['then', 'catch', 'finally']);

const WHY = 'outside an action: nothing knows which call was started last, or that one failed.';
const FIX =
  'Load the value with `computed(async (signal) => …)` and drop the signals written here; an `action()` is for saving a change the user makes.';

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.ASYNC_WRITE_OUTSIDE_ACTION, 'error');
  const isSignal = signalWrites(sourceFile, filePath, types);
  const text = (node: ts.Node): string => node.getText(sourceFile);
  const actions = isThanes(sourceFile, FN.ACTION);
  // A write is reported once: one in the callback of a `.then()` may come after an `await` of that callback too
  const reported = new Set<ts.Node>();

  /** Whether `node` is where this rule looks: not in an action's function, and not in a computed's */
  const looksAt = (node: ts.Node): boolean =>
    !(actions && callAround(node, FN.ACTION)) && !callAround(node, 'computed');

  const isWrite = (node: ts.Node): node is ts.CallExpression =>
    ts.isCallExpression(node) && node.arguments.length > 0 && isSignal(node.expression);

  const write = (node: ts.CallExpression, where: string): void => {
    if (reported.has(node)) return;
    reported.add(node);
    report(node, `\`${snippet(text(node), 40)}\` writes a signal ${where}, ${WHY}`, FIX);
  };

  /** The write that a call of a function of the file makes, one call deep (writeIn) */
  const writeOfCall = (node: ts.Node): ts.CallExpression | undefined => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return undefined;
    const called = declaredFunction(node.expression);
    return called && writeIn(called, isSignal);
  };

  const call = (node: ts.CallExpression, written: ts.CallExpression, where: string): void => {
    if (reported.has(node)) return;
    reported.add(node);
    const fn = snippet(text(node.expression), 20);
    report(node, `\`${fn}()\` writes \`${snippet(text(written.expression), 20)}\` ${where}, ${WHY}`, FIX);
  };

  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      SETTLED.has(node.expression.name.text) &&
      looksAt(node)
    ) {
      const method = `\`.${node.expression.name.text}()\``;
      for (const argument of node.arguments) {
        const given = bare(argument);
        if (ts.isArrowFunction(given) || ts.isFunctionExpression(given)) {
          ownNodes(given, (inner) => {
            if (isWrite(inner)) write(inner, `in ${method}`);
            else {
              const written = writeOfCall(inner);
              if (written) call(inner as ts.CallExpression, written, `in ${method}`);
            }
          });
        } else if (isSignal(given)) {
          report(given, `\`${snippet(text(given), 32)}\` is given to ${method}, which writes it ${WHY}`, FIX);
        }
      }
    }

    if (isAsync(node) && looksAt(node)) {
      const fn = node as ts.FunctionLikeDeclaration;
      const waiting: ts.Node[] = [];
      const writes: ts.CallExpression[] = [];
      const calls: [ts.CallExpression, ts.CallExpression][] = [];
      ownNodes(fn, (inner) => {
        if (waits(inner)) waiting.push(inner);
        else if (isWrite(inner)) writes.push(inner);
        else {
          const written = writeOfCall(inner);
          if (written) calls.push([inner as ts.CallExpression, written]);
        }
      });
      for (const written of writes) {
        if (waiting.some((wait) => reaches(wait, written, fn))) write(written, 'after an `await`');
      }
      for (const [called, written] of calls) {
        if (waiting.some((wait) => reaches(wait, called, fn))) call(called, written, 'after an `await`');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return diagnostics;
};

export const asyncWriteOutsideAction: LintRuleDefinition = {
  meta: {
    code: ErrorCode.ASYNC_WRITE_OUTSIDE_ACTION,
    name: 'async-write-outside-action',
    severity: 'error',
    description: 'A signal written after an await, or in .then(), belongs in an async computed or an action.',
  },
  check,
};
