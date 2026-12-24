/**
 * THANE409 — no-aliased-component-export
 *
 * A component is exported where it is declared, and has the one name it is declared under:
 *
 *   export const MyCounter = defineComponent(() => { ... });  // ✅
 *
 * The compiler derives a component's selector from the name it is declared under, so an export under
 * another name, or a separate export statement, would name it differently from its selector:
 *
 *   const _Internal = defineComponent(() => { ... });
 *   export { _Internal as MyCounter };  // ❌ THANE409
 *
 * A selector written in the call is a second name too, and `defineComponent` takes none:
 *
 *   export const MyCounter = defineComponent('ui-counter', () => { ... });  // ❌ THANE409
 *
 * A re-export of a component another file declares is fine: a file of re-exports (a barrel) works, and
 * child calls follow it to the component's own file.
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode } from '../../../errors.js';
import { writtenSelector, writtenSelectorWords } from '../../../utils/ast-utils.js';
import { createReporter, definitionWords, isDefineComponentExpr } from './lint-utils.js';

const check = (sourceFile: ts.SourceFile, filePath: string): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.NO_ALIASED_COMPONENT_EXPORT, 'error');

  // Collect all local variable names that are assigned defineComponent() or definePage(), each with its words
  const componentVarNames = new Map<string, ReturnType<typeof definitionWords>>();

  const collectComponentVars = (node: ts.Node) => {
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer && isDefineComponentExpr(decl.initializer)) {
          componentVarNames.set(decl.name.text, definitionWords(decl.initializer));
          // A selector written in the call: the component's selector comes from its name
          const written = writtenSelector(decl.initializer);
          if (written) report(written, ...writtenSelectorWords(decl.name.text, written.text));
        }
      }
    }
    node.forEachChild(collectComponentVars);
  };
  collectComponentVars(sourceFile);

  // An export statement of a local component: export default X, export { X as Y }, or export { X }
  for (const stmt of sourceFile.statements) {
    // export default X: a second name for what is exported as X. Nothing reads it: a route's loader picks
    // the page by name, and an import names it.
    if (ts.isExportAssignment(stmt) && !stmt.isExportEquals && ts.isIdentifier(stmt.expression)) {
      const words = componentVarNames.get(stmt.expression.text);
      if (words) {
        report(
          stmt,
          `The ${words.kind} \`${stmt.expression.text}\` is exported a second time as the default export of its module.`,
          `Remove this line, and import it by name: \`import { ${stmt.expression.text} } from '…'\`.`,
        );
      }
      continue;
    }
    if (
      ts.isExportDeclaration(stmt) &&
      !stmt.moduleSpecifier &&
      stmt.exportClause &&
      ts.isNamedExports(stmt.exportClause)
    ) {
      // Skip type-only export declarations: export type { ... } from '...'
      if (stmt.isTypeOnly) continue;

      for (const spec of stmt.exportClause.elements) {
        // Skip inline type-only specifiers: export { type X } from '...'
        if (spec.isTypeOnly) continue;

        const localName = (spec.propertyName ?? spec.name).text;
        const exportedName = spec.name.text;

        const words = componentVarNames.get(localName);
        // Aliased export of a local component variable
        if (words && localName !== exportedName) {
          report(
            spec,
            `The ${words.kind} \`${localName}\` is exported as \`${exportedName}\`, and its selector comes from the name it is declared under.`,
            `Declare and export it under one name: \`export const ${exportedName} = ${words.fn}(…)\`.`,
          );
        }

        // Non-aliased deferred export of a component: const X = ...; export { X };
        // This is allowed in principle (name matches), but the compiler's
        // extractComponentDefinitions only finds `export const X = defineComponent(...)`.
        // A separate `export { X }` won't be detected. Block it for safety.
        if (words && localName === exportedName) {
          report(
            spec,
            `The ${words.kind} \`${exportedName}\` is exported in an \`export { … }\` of its own, where the compiler does not find it.`,
            `Export it where it is declared: \`export const ${exportedName} = ${words.fn}(…)\`.`,
          );
        }
      }
    }
  }

  return diagnostics;
};

export const noAliasedComponentExport: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_ALIASED_COMPONENT_EXPORT,
    name: 'no-aliased-component-export',
    severity: 'error',
    description: 'A component is exported where it is declared, under its own name, which gives its selector.',
  },
  check,
};
