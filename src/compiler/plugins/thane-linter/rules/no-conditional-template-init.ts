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

import * as ts from 'typescript/ast';
import { ErrorCode } from '../../../errors.js';
import { isTaggedWith, isLogical } from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { TEMPLATE_TAGS, lintRule } from './lint-utils.js';

/** Whether a template with one of `tags` is written anywhere in `node` */
const holdsTemplate = (node: ts.Node, tags = TEMPLATE_TAGS): boolean =>
  isTaggedWith(node, tags) || !!node.forEachChild((child) => holdsTemplate(child, tags) || undefined);

/** What to write in place of a stylesheet chosen when the code runs */
const ONE_STYLESHEET =
  'Write one stylesheet with both sets of rules, and choose on the element: `class:name=${condition}`.';

export const noConditionalTemplateInit = lintRule(
  ErrorCode.NO_CONDITIONAL_TEMPLATE_INIT,
  'error',
  ({ sourceFile, text, report }) => {
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && node.initializer) {
        const init = node.initializer;

        // Ternary: const tpl = cond ? html`a` : html`b`
        if (ts.isConditionalExpression(init)) {
          if (holdsTemplate(init.whenTrue) || holdsTemplate(init.whenFalse)) {
            report(
              node,
              `\`${text(node.name)}\` is one of two templates, chosen by a ternary when the code runs, and the compiler reads templates at build time.`,
              holdsTemplate(init, [FN.HTML])
                ? 'Choose in the template that uses it: `${when(condition, html`…`, html`…`)}`.'
                : ONE_STYLESHEET,
            );
          }
        }

        // Logical expressions: const tpl = show && html`a`  or  const tpl = a || html`b`
        if (isLogical(init) && (holdsTemplate(init.left) || holdsTemplate(init.right))) {
          report(
            node,
            `\`${text(node.name)}\` is a template or not, decided by \`${text(init.operatorToken)}\` when the code runs, and the compiler reads templates at build time.`,
            holdsTemplate(init, [FN.HTML])
              ? 'Decide in the template that uses it: `${when(condition, html`…`)}`.'
              : ONE_STYLESHEET,
          );
        }
      }

      node.forEachChild(visit);
    };

    visit(sourceFile);
  },
);
