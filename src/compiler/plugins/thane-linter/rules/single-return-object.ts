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

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import {
  bare,
  getSetupFunction,
  isHtmlTemplate,
  valuesReturned,
  type WrittenFunction,
} from '../../../utils/ast-utils.js';
import { lintRule, isDefineComponentExpr } from './lint-utils.js';

const MESSAGE =
  'This `return` is not the last of its setup, and a component has one template, built from the last, so this one is never shown.';
const FIX = 'Return once, and choose in the template: `${when(condition, html`…`, html`…`)}`.';

const UNREAD_FIX =
  'Write it in the `return`: `return html`…``, or `return { template: html`…`, onMount }`, with `${when(…)}` for a choice.';

/** Whether a return writes what the compiler reads: an object, or a template alone */
const isRead = (returned: ts.Expression): boolean => {
  const value = bare(returned);
  return ts.isObjectLiteralExpression(value) || isHtmlTemplate(value);
};

export const singleReturnObject = lintRule(ErrorCode.SINGLE_RETURN_OBJECT, 'error', ({ sourceFile, text, report }) => {
  const checkSetup = (setup: WrittenFunction): void => {
    const returned = valuesReturned(setup);
    // Every return but the last, reported at its `return`
    for (const value of returned.slice(0, -1)) report(value.parent, MESSAGE, FIX);
    const last = returned.at(-1);
    if (last && !isRead(last)) {
      report(
        last,
        `This component returns \`${snippet(text(last))}\`, which the compiler does not read, so it has no template.`,
        UNREAD_FIX,
      );
    }
  };

  const visit = (node: ts.Node) => {
    const setup = isDefineComponentExpr(node) ? getSetupFunction(node) : undefined;
    if (setup) checkSetup(setup);
    node.forEachChild(visit);
  };

  visit(sourceFile);
});
