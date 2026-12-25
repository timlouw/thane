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
import { ErrorCode } from '../../../errors.js';
import { lintRule, definitionWords, isDefineComponentExpr } from './lint-utils.js';

export const noDefaultExportComponent = lintRule(
  ErrorCode.NO_DEFAULT_EXPORT_COMPONENT,
  'error',
  ({ sourceFile, report }) => {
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
  },
);
