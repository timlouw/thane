/** AST helpers for `defineComponent(…)` and `definePage(…)` calls. */

import ts from 'typescript';
import { isDefinePageCall, writtenSelector } from './ast-utils.js';

/**
 * The setup function of a `defineComponent(…)` or `definePage(…)` call: the first argument of a component
 * (`defineComponent(() => …)`), and the second of a page, after its route's pattern
 * (`definePage('/users/:id', () => …)`). The second also where a component's call starts with a selector, which
 * a lint rule reports (THANE409): the rest of the file is still read. Undefined when that argument is missing or
 * is not an arrow function or function expression.
 */
export const getSetupFunction = (call: ts.CallExpression): ts.ArrowFunction | ts.FunctionExpression | undefined => {
  const arg = call.arguments[isDefinePageCall(call) || writtenSelector(call) ? 1 : 0];
  return arg && (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) ? arg : undefined;
};

/** The expression inside any number of parentheses: `(({ … }))` gives the object literal. */
export const unwrapParens = (expr: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression;
  return expr;
};
