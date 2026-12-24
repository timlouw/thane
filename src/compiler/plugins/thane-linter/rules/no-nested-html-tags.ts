/**
 * THANE404 — no-nested-html-tags
 *
 * An `html` tagged template inside another is compiled where it is the whole `${}` (it is inlined), an argument
 * of a directive (a branch, a row, an empty template), or a prop of a child component (a slot, compiled in this
 * template's scope). Anywhere else in a `${}` it would be a plain value, and it is reported:
 *
 *   html`<div>${html`<span>${count()}</span>`}</div>`             // ✅ inlined
 *   html`<div>${when(show(), html`<p>Yes</p>`)}</div>`            // ✅ directive arguments
 *   html`${Card({ body: html`<p>${note()}</p>` })}`               // ✅ a slot
 *
 *   html`<div title=${show() ? html`<b>a</b>` : ''}>x</div>`      // ❌ THANE404: in a tag
 *   html`<div title=${html`<b>a</b>`}>x</div>`                    // ❌ THANE404: the value of an attribute
 *   html`<div>${label(html`<b>a</b>`)}</div>`                     // ❌ THANE404: a plain value
 *
 * JavaScript control flow of templates in content is THANE404 too, and the compiler reports it, with the
 * directive to write in its place (control-flow.ts), so this rule leaves its branches alone:
 *
 *   html`<div>${show() ? html`<p>Yes</p>` : null}</div>`          // ❌ ${when(show(), html`<p>Yes</p>`)}
 *   html`<ul>${items().map((i) => html`<li>${i}</li>`)}</ul>`     // ❌ ${repeat(items(), (i) => html`<li>${i}</li>`)}
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { FN } from '../../../utils/constants.js';
import { MarkupReader } from '../../../utils/template-markup.js';
import { createReporter, isTaggedWith } from './lint-utils.js';

/** Directive calls whose arguments may legitimately contain html`` */
const DIRECTIVE_CALLS: ReadonlySet<string> = new Set([FN.REPEAT, FN.WHEN]);

const isDirectiveCall = (node: ts.Node): boolean => {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  return ts.isIdentifier(callee) && DIRECTIVE_CALLS.has(callee.text);
};

/** The value of a property of the props object of a child component call: `Card({ body: html`…` })` */
const isSlotValue = (node: ts.Node): node is ts.PropertyAssignment =>
  ts.isPropertyAssignment(node) &&
  ts.isObjectLiteralExpression(node.parent) &&
  ts.isCallExpression(node.parent.parent) &&
  node.parent.parent.arguments[0] === node.parent &&
  ts.isIdentifier(node.parent.parent.expression) &&
  /^[A-Z]/.test(node.parent.parent.expression.text) &&
  isTaggedWith(node.initializer, [FN.HTML]);

const unwrap = (node: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
};

/**
 * The branches of JavaScript control flow in content, which the compiler reports with the directive to write: a
 * ternary's two (and those of the ternaries nested in them), the right side of `&&`, a `.map()` row's body. Null
 * for any other expression.
 */
const branchesOf = (expr: ts.Expression): { branches: ts.Expression[]; rest: ts.Node[] } | null => {
  const node = unwrap(expr);
  if (ts.isConditionalExpression(node)) {
    const inner = [node.whenTrue, node.whenFalse].map((b) => branchesOf(b) ?? { branches: [b], rest: [] });
    return { branches: inner.flatMap((b) => b.branches), rest: [node.condition, ...inner.flatMap((b) => b.rest)] };
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    const right = branchesOf(node.right) ?? { branches: [node.right], rest: [] };
    return { branches: right.branches, rest: [node.left, ...right.rest] };
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'map' &&
    node.arguments.length === 1
  ) {
    const row = node.arguments[0]!;
    if (ts.isArrowFunction(row) && !ts.isBlock(row.body)) {
      return { branches: [row.body], rest: [node.expression.expression, ...row.parameters] };
    }
  }
  return null;
};

const check = (sourceFile: ts.SourceFile, filePath: string): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.NO_NESTED_HTML_TAGS, 'error');

  const visit = (node: ts.Node, insideHtmlTag: boolean) => {
    if (isTaggedWith(node, [FN.HTML])) {
      if (insideHtmlTag) {
        report(
          node,
          `The template \`${snippet(node.getText(sourceFile), 32)}\` is inside another one in a place where it is a plain value and is not compiled.`,
          'Make it the whole `${…}`, an argument of `when()` or `repeat()`, or a prop of a child component.',
        );
        // Still visit children to catch deeper nesting
      }
      const template = node.template;
      if (ts.isTemplateExpression(template)) {
        const markup = new MarkupReader();
        markup.read(template.head.text);
        for (const span of template.templateSpans) {
          const { place } = markup;
          markup.read(span.literal.text);
          if (place === 'comment') continue;
          const inTag = place !== 'content';
          const flow = inTag ? null : branchesOf(span.expression);
          if (flow) {
            for (const branch of flow.branches) visit(branch, !isTaggedWith(unwrap(branch), [FN.HTML]));
            for (const other of flow.rest) visit(other, true);
            continue;
          }
          // A template that is the whole `${}` of a tag is the value of an attribute, which takes text
          if (inTag && isTaggedWith(span.expression, [FN.HTML])) {
            report(
              span.expression,
              `The template \`${snippet(span.expression.getText(sourceFile), 32)}\` is written as a value in a tag, where it is not compiled: an attribute takes text.`,
              'Write the text as the value, `title=${label()}`, and markup in the content of the element.',
            );
            visit(span.expression, false);
            continue;
          }
          // A template that is the whole `${}` is inlined; anything else in a `${}` is inside this one
          visit(span.expression, !isTaggedWith(span.expression, [FN.HTML]));
        }
      }
      return;
    }

    // Directive calls (repeat, when) inside html`` reset the nesting —
    // their template arguments are processed independently by the compiler.
    if (insideHtmlTag && isDirectiveCall(node)) {
      node.forEachChild((child) => visit(child, false));
      return;
    }

    // A child component's prop that is a template is a slot, compiled on its own
    if (insideHtmlTag && isSlotValue(node)) {
      visit(node.initializer, false);
      return;
    }

    node.forEachChild((child) => visit(child, insideHtmlTag));
  };

  visit(sourceFile, false);
  return diagnostics;
};

export const noNestedHtmlTags: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_NESTED_HTML_TAGS,
    name: 'no-nested-html-tags',
    severity: 'error',
    description:
      'An html`` template inside another is the whole ${…}, an argument of when() or repeat(), or a prop of a child component.',
  },
  check,
};
