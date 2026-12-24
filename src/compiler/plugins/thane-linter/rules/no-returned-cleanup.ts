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
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { createReporter, isDefineComponentExpr } from './lint-utils.js';
import { bare, type FunctionWritten } from './async-utils.js';

const isWritten = (node: ts.Node): node is FunctionWritten => ts.isArrowFunction(node) || ts.isFunctionExpression(node);

/** Whether a function is written where the value of `node` comes from: itself, or a branch of a condition */
const givesWrittenFunction = (node: ts.Expression): boolean => {
  const value = bare(node);
  if (isWritten(value)) return true;
  if (ts.isConditionalExpression(value)) {
    return givesWrittenFunction(value.whenTrue) || givesWrittenFunction(value.whenFalse);
  }
  if (ts.isBinaryExpression(value)) {
    const operator = value.operatorToken.kind;
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return givesWrittenFunction(value.right);
    if (operator === ts.SyntaxKind.BarBarToken || operator === ts.SyntaxKind.QuestionQuestionToken) {
      return givesWrittenFunction(value.left) || givesWrittenFunction(value.right);
    }
  }
  return false;
};

/** What a function returns, as it is written: its body, or the value of each `return` of its own */
const returnedBy = (fn: FunctionWritten | ts.MethodDeclaration): ts.Expression[] => {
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
const mountHook = (node: ts.Node): FunctionWritten | ts.MethodDeclaration | undefined => {
  if (!ts.isPropertyAssignment(node) && !ts.isMethodDeclaration(node)) return undefined;
  if (!ts.isIdentifier(node.name) || node.name.text !== 'onMount' || !ts.isObjectLiteralExpression(node.parent)) {
    return undefined;
  }
  let setup: ts.Node = node.parent;
  while (ts.isParenthesizedExpression(setup.parent) || ts.isReturnStatement(setup.parent) || ts.isBlock(setup.parent)) {
    setup = setup.parent;
  }
  const call = setup.parent.parent;
  if (!isWritten(setup.parent) || !call || !isDefineComponentExpr(call)) return undefined;
  if (ts.isMethodDeclaration(node)) return node;
  const given = bare(node.initializer);
  return isWritten(given) ? given : undefined;
};

/** Whether the value is one `onCleanup()` takes as it stands: a function, a name, a member or a call */
const isOneValue = (value: ts.Expression): boolean =>
  isWritten(value) || ts.isIdentifier(value) || ts.isPropertyAccessExpression(value) || ts.isCallExpression(value);

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.NO_RETURNED_CLEANUP, 'error');
  const text = (node: ts.Node): string => node.getText(sourceFile);
  const mayBeFunction = (node: ts.Expression, returned?: boolean): boolean =>
    types.mayBeFunction(filePath, node.getStart(sourceFile), node.end, returned);

  /** Whether the body of an arrow function is written to write: an assignment, or a signal called with a value */
  const writes = (value: ts.Expression): boolean => {
    if (ts.isBinaryExpression(value)) {
      const operator = value.operatorToken.kind;
      return operator >= ts.SyntaxKind.FirstAssignment && operator <= ts.SyntaxKind.LastAssignment;
    }
    return (
      ts.isCallExpression(value) &&
      value.arguments.length > 0 &&
      types.kindAt(filePath, value.expression.getStart(sourceFile), value.expression.end) === 'signal'
    );
  };

  /** Reports each function that `fn` returns, where nothing calls it: from an effect's function, or from `onMount` */
  const checkReturns = (fn: FunctionWritten | ts.MethodDeclaration, from: string, where: string): void => {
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
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'effect') {
      const given = node.arguments[0] && bare(node.arguments[0]);
      if (given && isWritten(given)) {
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
  return diagnostics;
};

export const noReturnedCleanup: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_RETURNED_CLEANUP,
    name: 'no-returned-cleanup',
    severity: 'error',
    description: 'An effect cleans up with onCleanup(): a function its function returns is never called.',
  },
  check,
};
