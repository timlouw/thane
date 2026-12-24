/**
 * THANE415 — no-unknown-component-key
 *
 * A setup function returns `template`, `styles`, `onMount` and `onDestroy`, and nothing reads any other key.
 * TypeScript does not report one (an object literal returned from a callback gets no excess-property check), so
 * a misspelled hook would never run:
 *
 *   return { template: html`…`, onMount: () => start() };     // ✅
 *   return { template: html`…`, onMoun: () => start() };      // ❌ did you mean 'onMount'?
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import { getSetupFunction } from '../../../utils/component-ast.js';
import { closestName } from '../../../utils/closest-name.js';
import { findReturnObjects } from '../../reactive-binding-compiler/index.js';
import { lintRule, isDefineComponentExpr } from './lint-utils.js';
import { propertyName } from '../../../utils/ast-utils.js';

/** The keys of a setup's return object */
export const COMPONENT_KEYS: readonly string[] = ['template', 'styles', 'onMount', 'onDestroy'];

export const noUnknownComponentKey = lintRule(ErrorCode.NO_UNKNOWN_COMPONENT_KEY, 'error', ({ sourceFile, report }) => {
  const visit = (node: ts.Node) => {
    const setup = isDefineComponentExpr(node) ? getSetupFunction(node) : undefined;
    for (const returned of setup ? findReturnObjects(setup) : []) {
      for (const property of returned.properties) {
        const key = propertyName(property);
        if (key === undefined || COMPONENT_KEYS.includes(key)) continue;
        const near = closestName(key, COMPONENT_KEYS);
        report(
          ts.isSpreadAssignment(property) ? property : property.name,
          `\`${snippet(key, 32)}\` is not a key a component's setup returns, so nothing reads it.`,
          near
            ? `Write \`${near}\`.`
            : `Return only ${COMPONENT_KEYS.map((name) => `\`${name}\``).join(', ')}, and keep anything else in the setup.`,
        );
      }
    }
    node.forEachChild(visit);
  };

  visit(sourceFile);
});
