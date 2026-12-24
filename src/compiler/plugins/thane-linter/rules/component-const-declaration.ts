/**
 * THANE408 — component-const-declaration
 *
 * Component declarations using `defineComponent()`, and page declarations using `definePage()`, must use `const`,
 * not `let` or `var`. Reassigning a component variable after creation
 * would break the compiler's static analysis and could cause selector
 * collisions or lost references.
 *
 *   export const MyCounter = defineComponent(() => { ... });  // ✅
 *
 *   export let MyCounter = defineComponent(() => { ... });    // ❌ THANE408
 *   export var MyCounter = defineComponent(() => { ... });    // ❌ THANE408
 *
 * And the call is the whole value of the declaration: that is the one place the compiler turns it into the
 * component's code. Anywhere else it stays the call it is written as, which throws when it runs:
 *
 *   export const pages = { Home: defineComponent(() => { ... }) };   // ❌ THANE408: a property
 *   export const Card = logged(defineComponent(() => { ... }));      // ❌ THANE408: an argument
 *   export const make = () => defineComponent(() => { ... });        // ❌ THANE408: what a function returns
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode } from '../../../errors.js';
import { createReporter, declarationKeyword, definitionWords, isDefineComponentExpr } from './lint-utils.js';

/** Whether a definition is the whole value of a declared name, `const Name = defineComponent(…)`: what the compiler compiles */
const isDeclared = (call: ts.CallExpression): boolean => {
  const declaration = call.parent;
  return (
    ts.isVariableDeclaration(declaration) &&
    declaration.initializer === call &&
    ts.isIdentifier(declaration.name) &&
    ts.isVariableStatement(declaration.parent.parent)
  );
};

/** `export default defineComponent(…)`, which THANE400 reports with the export to write */
const isDefaultExport = (call: ts.CallExpression): boolean => ts.isExportAssignment(call.parent);

const check = (sourceFile: ts.SourceFile, filePath: string): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.COMPONENT_CONST_DECLARATION, 'error');

  const visit = (node: ts.Node) => {
    if (ts.isVariableStatement(node)) {
      const keyword = declarationKeyword(node.declarationList);

      if (keyword !== 'const') {
        for (const decl of node.declarationList.declarations) {
          if (decl.initializer && isDefineComponentExpr(decl.initializer)) {
            report(
              decl,
              `The ${definitionWords(decl.initializer).kind} \`${decl.name.getText(sourceFile)}\` is declared with \`${keyword}\`, so it could be reassigned after the compiler has read it.`,
              'Declare it with `const`.',
            );
          }
        }
      }
    }

    if (isDefineComponentExpr(node) && !isDeclared(node) && !isDefaultExport(node)) {
      const { kind, fn, example } = definitionWords(node);
      report(
        node,
        `\`${fn}()\` is called where the compiler does not compile it, and it throws when it runs: a ${kind} is the whole value of a \`const\`.`,
        `Declare it on its own, \`const ${example} = ${fn}(…)\`, and use \`${example}\` here.`,
      );
    }

    node.forEachChild(visit);
  };

  visit(sourceFile);
  return diagnostics;
};

export const componentConstDeclaration: LintRuleDefinition = {
  meta: {
    code: ErrorCode.COMPONENT_CONST_DECLARATION,
    name: 'component-const-declaration',
    severity: 'error',
    description: "defineComponent() and definePage() are the whole value of a 'const' declaration.",
  },
  check,
};
