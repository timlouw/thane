/**
 * THANE403 — require-const-tagged-templates
 *
 * Tagged template literals `html` and `css` must be declared with `const`,
 * not `let` or `var`:
 *
 *   const header = html`<header>Title</header>`;  // ✅
 *   const styles = css`:host { color: red }`;     // ✅
 *
 *   let header = html`<header>Title</header>`;    // ❌ THANE403
 *   var styles = css`:host { color: red }`;       // ❌ THANE403
 *
 * Templates declared with `let`/`var` can be reassigned, making it
 * impossible for the compiler to resolve their value at compile time.
 * The compiler's template processing pipeline requires a statically
 * known template literal to generate binding code.
 *
 * An `html` template is compiled where it is a component's template (what its setup returns), a fragment (the
 * value of a `const`), or a part of another template. Anywhere else it would be a value that the code reads,
 * and a template is none when the code runs: the compiler leaves nothing of it.
 *
 *   const badge = (label: string) => html`<b>${label}</b>`;   // ❌ THANE403: what a function returns
 *   export const parts = { header: html`<h1>Orders</h1>` };    // ❌ THANE403: a property
 *   show(html`<p>Saved</p>`);                                  // ❌ THANE403: an argument
 *
 * A template inside another one is THANE404's, and a variable that is one of two templates THANE405's.
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import {
  isTaggedWith,
  isHtmlTemplate,
  isDefineComponentCall,
  isLogical,
  isWrittenFunction,
  wrapped,
} from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { TEMPLATE_TAGS, lintRule, reassignable } from './lint-utils.js';

/** A choice between values that is made when the code runs: a ternary, `&&`, `||`, `??` */
const isChoice = (node: ts.Node): node is ts.Expression => ts.isConditionalExpression(node) || isLogical(node);

/** Whether a function is the setup of a component or a page: an argument of its definition */
const isSetup = (fn: ts.Node): boolean =>
  isWrittenFunction(fn) && ts.isCallExpression(fn.parent) && isDefineComponentCall(fn.parent);

/**
 * Whether `value` is what a setup returns: the body of its arrow, or what a `return` of it gives. A `return`
 * in no function is one too: the docs show a template as the line a setup returns it with.
 */
const isSetupResult = (value: ts.Node): boolean => {
  const parent = value.parent;
  if (ts.isArrowFunction(parent)) return parent.body === value && isSetup(parent);
  if (!ts.isReturnStatement(parent)) return false;
  const fn = ts.findAncestor(parent, ts.isFunctionLike);
  return fn === undefined || isSetup(fn);
};

/** The `when()` or the `repeat()` that a template in no other template is written in: `const panel = when(open(), …)` */
const directiveAround = (template: ts.Node): string | undefined => {
  const call = ts.findAncestor(
    template,
    (node): node is ts.CallExpression =>
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      (node.expression.text === FN.WHEN || node.expression.text === FN.REPEAT),
  );
  return call && (call.expression as ts.Identifier).text;
};

/**
 * Whether an `html` template that is in no other template stands where the compiler compiles it, or where
 * another rule reports it.
 */
const isCompiledWhereItStands = (template: ts.TaggedTemplateExpression): boolean => {
  const value = wrapped(template);
  const parent = value.parent;
  // A fragment (one declared with `let` or `var` is reported above), or a statement, whose value nothing reads
  if (ts.isVariableDeclaration(parent) || ts.isExpressionStatement(parent)) return true;
  // A variable that is one of two templates: THANE405
  let chosen = value;
  while (isChoice(chosen.parent)) chosen = wrapped(chosen.parent);
  if (chosen !== value && ts.isVariableDeclaration(chosen.parent)) return true;
  // A component's template: what its setup returns, or the `template` of the object its setup returns
  const isTemplateProperty =
    ts.isPropertyAssignment(parent) &&
    ts.isIdentifier(parent.name) &&
    parent.name.text === 'template' &&
    ts.isObjectLiteralExpression(parent.parent);
  return isSetupResult(isTemplateProperty ? wrapped(parent.parent) : value);
};

export const requireConstTaggedTemplates = lintRule(
  ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES,
  'error',
  ({ sourceFile, text, report }) => {
    const visit = (node: ts.Node) => {
      for (const { declaration, keyword } of reassignable(node)) {
        if (declaration.initializer && isTaggedWith(declaration.initializer, TEMPLATE_TAGS)) {
          const tagName = declaration.initializer.tag.text;
          report(
            declaration,
            `\`${text(declaration.name)}\` holds ${tagName === 'html' ? 'an' : 'a'} \`${tagName}\` template and is declared with \`${keyword}\`, so the compiler cannot read it at build time.`,
            'Declare it with `const`.',
          );
        }
      }

      if (isHtmlTemplate(node)) {
        if (!isCompiledWhereItStands(node)) {
          const directive = directiveAround(node);
          report(
            node,
            `The template \`${snippet(text(node), 32)}\` stands where the compiler does not compile it, and a template is no value when the code runs.`,
            directive
              ? `Write the \`${directive}()\` in the component's own template, where it is shown: \`\${${directive}(…)}\`.`
              : 'Make it a fragment, `const name = html`…``, placed in a template as `${name}`; markup that takes values is a component.',
          );
        }
        // What is inside a template is compiled with it, or is THANE404's to report
        return;
      }

      node.forEachChild(visit);
    };

    visit(sourceFile);
  },
);
