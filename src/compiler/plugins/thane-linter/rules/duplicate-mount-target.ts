/**
 * THANE411 — duplicate-mount-target
 *
 * Detects multiple `mount()` calls in the same scope that target the same element, the default
 * target (document.body) included. Mounting two components to the same target appends duplicate
 * content and causes binding collisions.
 *
 * This is a compile-time check — no runtime overhead is added.
 *
 *   mount(App);                                                   // ✅ single mount
 *
 *   mount(App);                                                   // ❌ THANE411
 *   mount(Other, { target: document.body });                      //    both document.body
 *
 *   mount(App, { target: document.getElementById('app') });       // ✅ different targets
 *   mount(Nav, { target: document.getElementById('nav') });
 *
 *   mount(App, { target: el });                                   // ❌ THANE411
 *   mount(Other, { target: el! });                                //    the same variable
 *
 * A `const` that is looked up in the document is what it is looked up by: `const el = document.getElementById('app')`.
 */

import * as ts from 'typescript/ast';
import { ErrorCode, snippet } from '../../../errors.js';
import { bare, isFunctionCall, propertyName, shorthandName } from '../../../utils/ast-utils.js';
import { constValue } from '../../../utils/scope.js';
import { lintRule, locate } from './lint-utils.js';

const DEFAULT_TARGET = 'document.body';

/** What gives the same element each time */
const LOOKED_UP = /^document\.(?:body$|getElementById\(|querySelector\()/;

/** The key a target is compared by: a variable by its name or by what it is looked up by, anything else by its source text. */
const keyOf = (target: ts.Expression, sourceFile: ts.SourceFile): string => {
  const inner = bare(target);
  if (!ts.isIdentifier(inner)) return inner.getText(sourceFile);
  const lookup = constValue(inner)?.getText(sourceFile);
  return lookup && LOOKED_UP.test(lookup) ? lookup : `var:${inner.text}`;
};

/**
 * The key of a `mount(App, { target, … })` call's target; document.body when it has none. A call whose
 * options are not an object literal (`mount(App, options)`, `mount(...args)`) has a target the rule cannot
 * know, and is not compared.
 */
const getTargetKey = (call: ts.CallExpression, sourceFile: ts.SourceFile): string | null => {
  const [app, options] = call.arguments;
  if (!app || ts.isSpreadElement(app)) return null;
  if (!options) return DEFAULT_TARGET;
  if (!ts.isObjectLiteralExpression(options)) return null;
  for (const prop of options.properties) {
    if (propertyName(prop) !== 'target') continue;
    if (ts.isShorthandPropertyAssignment(prop)) return keyOf(shorthandName(prop), sourceFile);
    if (ts.isPropertyAssignment(prop)) return keyOf(prop.initializer, sourceFile);
  }
  return DEFAULT_TARGET;
};

export const duplicateMountTarget = lintRule(ErrorCode.DUPLICATE_MOUNT_TARGET, 'warning', ({ sourceFile, report }) => {
  // mount() calls are compared within the function they appear in: calls in different closures may
  // legally use variables of the same name (a `const t = document.createElement('div')` in each)
  const scopeStack: Array<Map<string, ts.CallExpression>> = [new Map()];

  const visit = (node: ts.Node) => {
    const isScopeBoundary =
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node);
    if (isScopeBoundary) scopeStack.push(new Map());

    const targetKey = isFunctionCall(node, 'mount') ? getTargetKey(node, sourceFile) : null;
    if (targetKey !== null) {
      const scope = scopeStack[scopeStack.length - 1]!;
      const existing = scope.get(targetKey);
      if (existing) {
        const target = snippet(targetKey.replace(/^var:/, ''));
        report(
          node,
          `This \`mount()\` has the target of the one on line ${locate(sourceFile, existing).line}, \`${target}\`, so both components are appended to it.`,
          'Give each `mount()` a `target` element of its own.',
        );
      } else {
        scope.set(targetKey, node as ts.CallExpression);
      }
    }

    node.forEachChild(visit);
    if (isScopeBoundary) scopeStack.pop();
  };

  visit(sourceFile);
});
