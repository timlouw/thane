/**
 * THANE405 — no-conditional-template-init
 *
 * Variables initialized with `html` or `css` tagged templates must use
 * a direct tagged template literal — not a conditional (ternary), logical
 * expression, or other dynamic initializer:
 *
 *   const header = html`<header>Title</header>`;              // ✅
 *   const styles = css`:host { color: red }`;                 // ✅
 *
 *   const tpl = isAdmin                                       // ❌ THANE405
 *     ? html`<div>Admin</div>`
 *     : html`<div>User</div>`;
 *
 *   const tpl = show && html`<div>Content</div>`;             // ❌ THANE405
 *
 * The compiler resolves template variable values at compile time via AST
 * analysis. A conditional initializer is opaque — the compiler cannot
 * determine which branch is taken, so the template cannot be inlined.
 * Use `when()` for conditional template rendering instead.
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode } from '../../../errors.js';
import { FN } from '../../../utils/constants.js';
import { TEMPLATE_TAGS, createReporter, isTaggedWith } from './lint-utils.js';

/**
 * Recursively check whether a node contains an html`` or css`` tagged template.
 */
const containsTemplateTag = (node: ts.Node, tags: readonly string[] = TEMPLATE_TAGS): boolean => {
  if (isTaggedWith(node, tags)) return true;
  let found = false;
  node.forEachChild((child) => {
    if (!found) found = containsTemplateTag(child, tags);
  });
  return found;
};

/** What to write in place of a stylesheet chosen when the code runs */
const ONE_STYLESHEET =
  'Write one stylesheet with both sets of rules, and choose on the element: `class:name=${condition}`.';

const check = (sourceFile: ts.SourceFile, filePath: string): Diagnostic[] => {
  const { diagnostics, report } = createReporter(
    sourceFile,
    filePath,
    ErrorCode.NO_CONDITIONAL_TEMPLATE_INIT,
    'warning',
  );

  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const init = node.initializer;

      // Ternary: const tpl = cond ? html`a` : html`b`
      if (ts.isConditionalExpression(init)) {
        if (containsTemplateTag(init.whenTrue) || containsTemplateTag(init.whenFalse)) {
          report(
            node,
            `\`${node.name.getText(sourceFile)}\` is one of two templates, chosen by a ternary when the code runs, and the compiler reads templates at build time.`,
            containsTemplateTag(init, [FN.HTML])
              ? 'Choose in the template that uses it: `${when(condition, html`…`, html`…`)}`.'
              : ONE_STYLESHEET,
          );
        }
      }

      // Logical expressions: const tpl = show && html`a`  or  const tpl = a || html`b`
      if (
        ts.isBinaryExpression(init) &&
        (init.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
          init.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
          init.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
      ) {
        if (containsTemplateTag(init.left) || containsTemplateTag(init.right)) {
          report(
            node,
            `\`${node.name.getText(sourceFile)}\` is a template or not, decided by \`${init.operatorToken.getText(sourceFile)}\` when the code runs, and the compiler reads templates at build time.`,
            containsTemplateTag(init, [FN.HTML])
              ? 'Decide in the template that uses it: `${when(condition, html`…`)}`.'
              : ONE_STYLESHEET,
          );
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return diagnostics;
};

export const noConditionalTemplateInit: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_CONDITIONAL_TEMPLATE_INIT,
    name: 'no-conditional-template-init',
    severity: 'warning',
    description: 'Tagged templates must not use conditional/logical initializers.',
  },
  check,
};
