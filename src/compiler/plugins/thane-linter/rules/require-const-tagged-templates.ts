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
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { isDefineComponentCall } from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { TEMPLATE_TAGS, createReporter, declarationKeyword, isTaggedWith } from './lint-utils.js';

/** What leaves a value as it is: parentheses, `as`, `satisfies`, `!` */
const isWrapper = (node: ts.Node): boolean =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isNonNullExpression(node);

/** `node` with the wrappers around it */
const wrapped = (node: ts.Node): ts.Node => {
  while (isWrapper(node.parent)) node = node.parent;
  return node;
};

/** A choice between values that is made when the code runs: a ternary, `&&`, `||`, `??` */
const isChoice = (node: ts.Node): boolean =>
  ts.isConditionalExpression(node) ||
  (ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
      node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken));

/** Whether a function is the setup of a component or a page: an argument of its definition */
const isSetup = (fn: ts.Node): boolean =>
  (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) &&
  ts.isCallExpression(fn.parent) &&
  isDefineComponentCall(fn.parent);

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

const check = (sourceFile: ts.SourceFile, filePath: string): Diagnostic[] => {
  const { diagnostics, report } = createReporter(
    sourceFile,
    filePath,
    ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES,
    'error',
  );

  const visit = (node: ts.Node) => {
    if (ts.isVariableStatement(node)) {
      const keyword = declarationKeyword(node.declarationList);

      if (keyword !== 'const') {
        for (const decl of node.declarationList.declarations) {
          if (decl.initializer && isTaggedWith(decl.initializer, TEMPLATE_TAGS)) {
            const tagName = decl.initializer.tag.text;
            report(
              decl,
              `\`${decl.name.getText(sourceFile)}\` holds ${tagName === 'html' ? 'an' : 'a'} \`${tagName}\` template and is declared with \`${keyword}\`, so the compiler cannot read it at build time.`,
              'Declare it with `const`.',
            );
          }
        }
      }
    }

    if (isTaggedWith(node, [FN.HTML])) {
      if (!isCompiledWhereItStands(node)) {
        const directive = directiveAround(node);
        report(
          node,
          `The template \`${snippet(node.getText(sourceFile), 32)}\` stands where the compiler does not compile it, and a template is no value when the code runs.`,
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
  return diagnostics;
};

export const requireConstTaggedTemplates: LintRuleDefinition = {
  meta: {
    code: ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES,
    name: 'require-const-tagged-templates',
    severity: 'error',
    description:
      "html`` and css`` templates use 'const' declarations, and an html`` template stands where it is compiled.",
  },
  check,
};
