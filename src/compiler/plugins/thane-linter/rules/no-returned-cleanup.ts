/**
 * THANE428 — no-returned-cleanup
 *
 * An effect cleans up after a run with `onCleanup()`, called in the run. What its function returns is not used:
 * a cleanup that is returned, as some frameworks have it, is never called.
 *
 *   effect(() => {
 *     const id = setInterval(tick, delay());
 *     return () => clearInterval(id);              // ❌ never called
 *   });
 *
 *   effect(() => {
 *     const id = setInterval(tick, delay());
 *     onCleanup(() => clearInterval(id));          // ✅ before the next run, and when the effect is disposed
 *   });
 *
 * Reported for a function written where the function `effect()` is given returns: in a `return`, or as the body
 * of an arrow function (`effect(() => () => stop())`), a branch of a condition included. With the build's type
 * check it is also reported for anything else returned that is a function by its type
 * (`effect(() => source.subscribe(update))`, `return stop`), and for a function given by name that returns one
 * (`effect(start)`).
 *
 * `onMount` is the same: what the function a setup returns under that name returns is not used, and
 * `onCleanup()` in it runs when the component is destroyed.
 *
 * An arrow function's body that is an assignment or a write of a signal (`effect(() => (handler = pick(mode())))`,
 * `effect(() => handler(pick(mode())))`) is written for the write, and is not reported for the value it gives.
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import { bare, isFunctionCall, isLogical, isWrittenFunction, type WrittenFunction } from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { assignedBy, isDefineComponentExpr, lintRule } from './lint-utils.js';

/** Whether a function is written where the value of `node` comes from: itself, or a branch of a condition */
const givesWrittenFunction = (node: ts.Expression): boolean => {
  const value = bare(node);
  if (isWrittenFunction(value)) return true;
  if (ts.isConditionalExpression(value)) {
    return givesWrittenFunction(value.whenTrue) || givesWrittenFunction(value.whenFalse);
  }
  if (!isLogical(value)) return false;
  // What `&&` gives is its right side, when that is a function
  const either = value.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken;
  return givesWrittenFunction(value.right) || (either && givesWrittenFunction(value.left));
};

/** What a function returns, as it is written: its body, or the value of each `return` of its own */
const returnedBy = (fn: WrittenFunction | ts.MethodDeclaration): ts.Expression[] => {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [fn.body];
  const found: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLikeDeclaration(node)) return;
    if (ts.isReturnStatement(node) && node.expression) found.push(node.expression);
    node.forEachChild(visit);
  };
  fn.body.forEachChild(visit);
  return found;
};

/** The function a component's setup returns as its `onMount`, when `node` is that member of what it returns */
const mountHook = (node: ts.Node): WrittenFunction | ts.MethodDeclaration | undefined => {
  if (!ts.isPropertyAssignment(node) && !ts.isMethodDeclaration(node)) return undefined;
  if (!ts.isIdentifier(node.name) || node.name.text !== 'onMount' || !ts.isObjectLiteralExpression(node.parent)) {
    return undefined;
  }
  let setup: ts.Node = node.parent;
  while (ts.isParenthesizedExpression(setup.parent) || ts.isReturnStatement(setup.parent) || ts.isBlock(setup.parent)) {
    setup = setup.parent;
  }
  const call = setup.parent.parent;
  if (!isWrittenFunction(setup.parent) || !call || !isDefineComponentExpr(call)) return undefined;
  if (ts.isMethodDeclaration(node)) return node;
  const given = bare(node.initializer);
  return isWrittenFunction(given) ? given : undefined;
};

/** Whether the value is one `onCleanup()` takes as it stands: a function, a name, a member or a call */
const isOneValue = (value: ts.Expression): boolean =>
  isWrittenFunction(value) ||
  ts.isIdentifier(value) ||
  ts.isPropertyAccessExpression(value) ||
  ts.isCallExpression(value);

export const noReturnedCleanup = lintRule(
  ErrorCode.NO_RETURNED_CLEANUP,
  'error',
  ({ sourceFile, filePath, types, kindOf, text, report }) => {
    const mayBeFunction = (node: ts.Expression, returned?: boolean): boolean =>
      types.mayBeFunction(filePath, node.getStart(sourceFile), node.end, returned);

    /** Whether the body of an arrow function is written to write: an assignment, or a signal called with a value */
    const writes = (value: ts.Expression): boolean =>
      !!assignedBy(value) ||
      (ts.isCallExpression(value) && value.arguments.length > 0 && kindOf(value.expression) === 'signal');

    /** Reports each function that `fn` returns, where nothing calls it: from an effect's function, or from `onMount` */
    const checkReturns = (fn: WrittenFunction | ts.MethodDeclaration, from: string, where: string): void => {
      const isBody = !!fn.body && !ts.isBlock(fn.body);
      for (const returned of returnedBy(fn)) {
        const value = bare(returned);
        if (isBody && writes(value)) continue;
        const written = givesWrittenFunction(value);
        if (!written && !mayBeFunction(returned)) continue;
        // A body that is a call may be written for the call: the fix says what to do then, in the same sentence
        const forItself = isBody && !written;
        const call = `\`onCleanup(${snippet(text(value), forItself ? 48 : 72)})\``;
        report(
          returned,
          `\`${snippet(text(returned), 40)}\` is returned from ${from}.`,
          !isOneValue(value)
            ? `Register the cleanup ${where}, where it is made, with \`onCleanup(…)\`, and return nothing.`
            : forItself
              ? `Register it ${where} instead, ${call}, or give the function a body in braces if it is no cleanup.`
              : `Register it ${where} instead: ${call}.`,
        );
      }
    };

    const visit = (node: ts.Node): void => {
      const hook = mountHook(node);
      if (hook) checkReturns(hook, '`onMount`, and nothing calls what `onMount` returns', 'there');
      if (ts.isCallExpression(node) && isFunctionCall(node, FN.EFFECT)) {
        const given = node.arguments[0] && bare(node.arguments[0]);
        if (given && isWrittenFunction(given)) {
          checkReturns(given, "an effect's function, and nothing calls what an effect returns", 'in the run');
        } else if (given && mayBeFunction(given, true)) {
          const name = snippet(text(given), 40);
          report(
            given,
            `\`${name}\` returns a function, and nothing calls what the function of an effect returns.`,
            `Call it in the effect and register what it returns: \`effect(() => onCleanup(${name}()))\`.`,
          );
        }
      }
      node.forEachChild(visit);
    };

    visit(sourceFile);
  },
);
