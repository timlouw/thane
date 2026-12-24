/**
 * THANE413 — no-aliased-thane-import
 *
 * The compiler finds the template markers (`html`, `css`, `when`, `repeat`), `defineComponent`, `definePage`
 * and `defineRoutes` by their names, so they are imported under those names:
 *
 *   import { defineComponent, html, repeat } from 'thane';  // ✅
 *
 *   import { html as h } from 'thane';                      // ❌ THANE413: h`…` is never compiled
 *
 *   import * as thane from 'thane';
 *   thane.html`<p>…</p>`;                                   // ❌ THANE413
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode } from '../../../errors.js';
import { FN } from '../../../utils/constants.js';
import { createReporter } from './lint-utils.js';

/** The names the compiler reads a construct by, for each module that exports them */
const COMPILED_BY_NAME: Readonly<Record<string, ReadonlySet<string>>> = {
  'thane': new Set([FN.HTML, FN.CSS, FN.WHEN, FN.REPEAT, FN.DEFINE_COMPONENT, FN.DEFINE_PAGE, 'ref']),
  'thane/router': new Set(['defineRoutes']),
};

const check = (sourceFile: ts.SourceFile, filePath: string): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.NO_ALIASED_THANE_IMPORT, 'error');

  /** The module each namespace import reads */
  const namespaces = new Map<string, string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const module = statement.moduleSpecifier.text;
    const byName = COMPILED_BY_NAME[module];
    if (!byName) continue;
    const clause = statement.importClause;
    if (!clause || clause.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.set(bindings.name.text, module);
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      const imported = (element.propertyName ?? element.name).text;
      if (element.isTypeOnly || !byName.has(imported) || element.name.text === imported) continue;
      report(
        element,
        `\`${imported}\` is imported as \`${element.name.text}\`, and the compiler finds it only under its own name.`,
        `Import it as \`${imported}\`: \`import { ${imported} } from '${module}'\`.`,
      );
    }
  }

  if (namespaces.size > 0) {
    const visit = (node: ts.Node): void => {
      const module =
        ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)
          ? namespaces.get(node.expression.text)
          : undefined;
      if (module && ts.isPropertyAccessExpression(node) && COMPILED_BY_NAME[module]!.has(node.name.text)) {
        report(
          node,
          `\`${node.getText(sourceFile)}\` reads \`${node.name.text}\` through a namespace import, and the compiler finds it only under its own name.`,
          `Import it by name: \`import { ${node.name.text} } from '${module}'\`.`,
        );
      }
      node.forEachChild(visit);
    };
    visit(sourceFile);
  }

  return diagnostics;
};

export const noAliasedThaneImport: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_ALIASED_THANE_IMPORT,
    name: 'no-aliased-thane-import',
    severity: 'error',
    description:
      'The template markers, defineComponent, definePage and defineRoutes are imported under their own names.',
  },
  check,
};
