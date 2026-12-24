/**
 * THANE435 — no-endless-effect
 *
 * An effect follows every signal it reads, the one it writes too, and runs again until a run writes no other value.
 * One that writes a signal with a value that is always another one than it read never comes to that.
 *
 *   effect(() => {
 *     query();
 *     searches(searches() + 1);                         // ❌ runs again for its own write, without end
 *   });
 *   effect(() => rows(rows().filter(isOpen)));          // ❌ a new array each time
 *
 *   effect(() => {
 *     query();
 *     searches(untrack(() => searches()) + 1);          // ✅ reads it without following it
 *   });
 *
 * Reported for a write that every run of the effect makes, of a value made from a read of the same signal which can
 * never be the value that was read: with something added to it or taken from it, turned round with `!`, or in a new
 * array or object. Not reported: a write in a condition, or after a `return`, and any other value (`n(Math.min(n(), 10))`,
 * `text(text().trim())`), which may be the same one and is where an effect that corrects a signal comes to rest.
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { createReporter } from './lint-utils.js';
import {
  bare,
  functionGivenTo,
  isAsync,
  isThanes,
  ownNodes,
  signalWrites,
  type FunctionWritten,
} from './async-utils.js';

/** The methods of an array that give a new one, and that a text does not have */
const GIVES_NEW_ARRAY = new Set(['map', 'filter', 'flatMap', 'flat', 'toSorted', 'toReversed', 'toSpliced']);

/** Whether every run of `fn` comes to `node`: nothing around it is a condition, and nothing before it leaves */
const always = (node: ts.Node, fn: FunctionWritten): boolean => {
  for (let inner = node, outer = node.parent; inner !== fn.body; inner = outer, outer = outer.parent) {
    const passes =
      ts.isBlock(outer) ||
      ts.isExpressionStatement(outer) ||
      ts.isParenthesizedExpression(outer) ||
      ts.isVoidExpression(outer) ||
      (ts.isTryStatement(outer) && inner !== outer.catchClause) ||
      outer === fn;
    if (!passes) return false;
  }
  let left = false;
  ownNodes(fn, (inner) => {
    if ((ts.isReturnStatement(inner) || ts.isThrowStatement(inner)) && inner.pos < node.pos) left = true;
  });
  return !left;
};

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.NO_ENDLESS_EFFECT, 'error');
  if (!isThanes(sourceFile, 'effect')) return diagnostics;
  const isSignal = signalWrites(sourceFile, filePath, types);
  const text = (node: ts.Node): string => node.getText(sourceFile);

  /** The read of `signal` in `node`, not one of a function written there: `untrack(() => n())` follows nothing */
  const readIn = (node: ts.Node, signal: string): ts.CallExpression | undefined => {
    if (ts.isFunctionLike(node)) return undefined;
    if (ts.isCallExpression(node) && node.arguments.length === 0 && text(node.expression) === signal) return node;
    return node.forEachChild((inner) => readIn(inner, signal));
  };

  /** The read of `signal` that `value` is made from, where `value` is never what was read */
  const changes = (value: ts.Expression, signal: string): ts.CallExpression | undefined => {
    const given = bare(value);
    if (ts.isArrayLiteralExpression(given) || ts.isObjectLiteralExpression(given)) return readIn(given, signal);
    const isRead = (node: ts.Expression): ts.CallExpression | undefined => {
      const read = bare(node);
      return ts.isCallExpression(read) && readIn(read, signal) === read ? read : undefined;
    };
    if (ts.isPrefixUnaryExpression(given) && given.operator === ts.SyntaxKind.ExclamationToken) {
      return isRead(given.operand);
    }
    if (ts.isBinaryExpression(given)) {
      const operator = given.operatorToken.kind;
      if (operator === ts.SyntaxKind.PlusToken) return isRead(given.left) ?? isRead(given.right);
      return operator === ts.SyntaxKind.MinusToken ? isRead(given.left) : undefined;
    }
    return ts.isCallExpression(given) &&
      ts.isPropertyAccessExpression(given.expression) &&
      GIVES_NEW_ARRAY.has(given.expression.name.text)
      ? readIn(given.expression.expression, signal)
      : undefined;
  };

  const visit = (node: ts.Node): void => {
    const fn = functionGivenTo(node, 'effect');
    if (fn && !isAsync(fn)) {
      ownNodes(fn, (inner) => {
        if (!ts.isCallExpression(inner) || inner.arguments.length !== 1 || !isSignal(inner.expression)) return;
        const signal = text(inner.expression);
        const read = changes(inner.arguments[0]!, signal);
        if (!read || !always(inner, fn)) return;
        const name = snippet(signal, 20);
        report(
          inner,
          `\`${snippet(text(inner), 40)}\` writes \`${name}\` in an effect that reads it, with another value each time: it runs again without end.`,
          `Read it without following it, \`untrack(() => ${name}())\`, or write it in the handler that makes the change.`,
        );
      });
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return diagnostics;
};

export const noEndlessEffect: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_ENDLESS_EFFECT,
    name: 'no-endless-effect',
    severity: 'error',
    description: 'An effect does not write a signal it reads with a value that is always another one.',
  },
  check,
};
