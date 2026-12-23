/**
 * THANE412 — single-return-object
 *
 * A component's setup function returns once: one object, or one template alone:
 *
 *   export const Card = defineComponent(() => {                // ✅
 *     return html`${when(ready(), html`<p>…</p>`, html`<p>…</p>`)}`;
 *   });
 *
 *   export const Card = defineComponent(() => {
 *     if (!ready()) return html`<p>Loading</p>`;                // ❌ THANE412
 *     return { template: html`<p>…</p>` };
 *   });
 *
 *   export const Card = defineComponent(() => makeView());    // ❌ THANE412
 *
 * The compiler builds one template per component, from the last return, so every branch would
 * render it (and the earlier objects' hooks and styles would be lost; an earlier template alone
 * would render nothing). It reads that object or template where the return writes it, so one that
 * returns a name, a call or a choice of templates has none. Returns are found as the compiler finds them: at any depth, but not
 * inside a nested function.
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { getSetupFunction, writtenValue } from '../../../utils/component-ast.js';
import { isHtmlTemplate } from '../../../utils/index.js';
import { createReporter, isDefineComponentExpr } from './lint-utils.js';

const MESSAGE =
  'This `return` is not the last of its setup, and a component has one template, built from the last, so this one is never shown.';
const FIX = 'Return once, and choose in the template: `${when(condition, html`…`, html`…`)}`.';

const UNREAD_FIX =
  'Write it in the `return`: `return html`…``, or `return { template: html`…`, onMount }`, with `${when(…)}` for a choice.';

/** Whether a return writes what the compiler reads: an object, or a template alone */
const isRead = (returned: ts.Expression): boolean => {
  const value = writtenValue(returned);
  return ts.isObjectLiteralExpression(value) || (ts.isTaggedTemplateExpression(value) && isHtmlTemplate(value));
};

/** The returns of a value in a setup's body, outside nested functions, in source order (one of none is a type error) */
const returnsOf = (body: ts.Block): ts.ReturnStatement[] => {
  const returns: ts.ReturnStatement[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) returns.push(node);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
  return returns;
};

const check = (sourceFile: ts.SourceFile, filePath: string): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.SINGLE_RETURN_OBJECT, 'error');

  const checkSetup = (setup: ts.ArrowFunction | ts.FunctionExpression): void => {
    const returns = ts.isBlock(setup.body) ? returnsOf(setup.body) : [];
    // Every return but the last, reported at its `return`
    for (const returned of returns.slice(0, -1)) report(returned, MESSAGE, FIX);
    const last = ts.isBlock(setup.body) ? returns.at(-1)?.expression : setup.body;
    if (last && !isRead(last)) {
      report(
        last,
        `This component returns \`${snippet(last.getText(sourceFile))}\`, which the compiler does not read, so it has no template.`,
        UNREAD_FIX,
      );
    }
  };

  const visit = (node: ts.Node) => {
    const setup = isDefineComponentExpr(node) ? getSetupFunction(node) : undefined;
    if (setup) checkSetup(setup);
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return diagnostics;
};

export const singleReturnObject: LintRuleDefinition = {
  meta: {
    code: ErrorCode.SINGLE_RETURN_OBJECT,
    name: 'single-return-object',
    severity: 'error',
    description: 'A component setup function returns once: one object, or one template.',
  },
  check,
};
