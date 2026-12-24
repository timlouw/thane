/**
 * THANE400 — no-default-export-component
 *
 * defineComponent() must use a named export so the compiler can auto-derive
 * the component selector from the export name:
 *
 *   export const MyCounter = defineComponent(() => { ... });  // ✅
 *   export default defineComponent(() => { ... });            // ❌ THANE400
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode } from '../../../errors.js';
import { createReporter, definitionWords, isDefineComponentExpr } from './lint-utils.js';

const check = (sourceFile: ts.SourceFile, filePath: string): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.NO_DEFAULT_EXPORT_COMPONENT, 'error');

  for (const stmt of sourceFile.statements) {
    // export default defineComponent(...), export default definePage(...)
    if (ts.isExportAssignment(stmt) && !stmt.isExportEquals && isDefineComponentExpr(stmt.expression)) {
      const { kind, fn, example } = definitionWords(stmt.expression);
      report(
        stmt,
        `This ${kind} is the default export of its module, so it has no name to take its selector from.`,
        `Declare it under a name: \`export const ${example} = ${fn}(…)\`.`,
      );
    }
  }

  return diagnostics;
};

export const noDefaultExportComponent: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_DEFAULT_EXPORT_COMPONENT,
    name: 'no-default-export-component',
    severity: 'error',
    description: 'defineComponent() and definePage() must use a named export so the selector can be auto-derived.',
  },
  check,
};
