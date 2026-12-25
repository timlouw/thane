/** What a component's `defineComponent(…)` or `definePage(…)` call holds, as its file writes it. */

import * as ts from 'typescript/ast';
import {
  bare,
  isHtmlTemplate,
  isTaggedWith,
  isWrittenFunction,
  propertyName,
  shorthandName,
  valuesReturned,
  type WrittenFunction,
} from '../../utils/ast-utils.js';
import { FN } from '../../utils/constants.js';
import { valueOf } from '../../utils/scope.js';
import type { SourceEdit } from '../../utils/source-editor.js';

/** What a setup's return object can hold that runs later */
const HOOKS: ReadonlySet<string | undefined> = new Set(['onMount', 'onDestroy']);

/** Whether a property is a hook that does nothing: an arrow function, a function expression or a method with an empty body */
const isEmptyHook = (property: ts.ObjectLiteralElementLike): boolean => {
  const hook = ts.isPropertyAssignment(property) ? property.initializer : property;
  return (
    HOOKS.has(propertyName(property)) &&
    (isWrittenFunction(hook) || ts.isMethodDeclaration(hook)) &&
    !!hook.body &&
    ts.isBlock(hook.body) &&
    hook.body.statements.length === 0
  );
};

/** The html template that an expression gives: the one it writes, or the one of the const that it names */
export const templateOf = (node: ts.Expression | undefined): ts.TaggedTemplateExpression | undefined => {
  const value = node && bare(node);
  const template = value && ts.isIdentifier(value) ? valueOf(value) : value;
  return isHtmlTemplate(template) ? template : undefined;
};

/** The html template that a property of an object holds: `template: html`…``, `template: view` or `{ template }` */
export const templateIn = (
  property: ts.ObjectLiteralElementLike | undefined,
): ts.TaggedTemplateExpression | undefined => {
  if (!property) return undefined;
  if (ts.isShorthandPropertyAssignment(property)) return templateOf(shorthandName(property));
  return ts.isPropertyAssignment(property) ? templateOf(property.initializer) : undefined;
};

/**
 * What a setup returns: its object, or the html template it returns alone, `() => html`…``. Of several returns the
 * last is the component's (THANE412 reports the others).
 */
export const returnOf = (
  setup: WrittenFunction,
): { object?: ts.ObjectLiteralExpression; template?: ts.TaggedTemplateExpression | undefined } => {
  const returned = valuesReturned(setup).map(bare);
  const object = returned.findLast(ts.isObjectLiteralExpression);
  if (!object) return { template: returned.findLast(isHtmlTemplate) };
  return { object, template: templateIn(object.properties.find((one) => propertyName(one) === 'template')) };
};

/** Calls a setup makes that create nothing a component owns: thane's signals, components and template markers */
const OWNERLESS_CALLS: ReadonlySet<string> = new Set([
  'signal',
  'batch',
  'untrack',
  FN.DEFINE_COMPONENT,
  FN.DEFINE_PAGE,
  'ref',
  FN.HTML,
  FN.CSS,
  FN.WHEN,
  FN.REPEAT,
]);

/** Calls that create what the running setup or effect owns */
const OWNED_CALLS: ReadonlySet<string> = new Set(['computed', 'effect', 'onCleanup', FN.LINKED]);

/**
 * Whether a component's setup may create what the component disposes when it is destroyed (a computed, an
 * effect, a linked signal, an onCleanup function): it calls computed(), effect(), linked() or onCleanup(), or,
 * while it runs, makes any call or `new` other than thane's signals and markers (a helper may create them). A
 * call inside a function the setup declares, such as a handler, runs later, outside the setup, and owns nothing.
 */
export const createsOwned = (setup: WrittenFunction): boolean => {
  let found = false;
  const visit = (node: ts.Node, running: boolean): void => {
    if (found) return;
    // A template's expressions are compiled into the binding code, which runs after the setup
    if (isTaggedWith(node, [FN.HTML, FN.CSS])) return;
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const callee = ts.isIdentifier(node.expression) ? node.expression.text : undefined;
      if ((callee && OWNED_CALLS.has(callee)) || (running && !(callee && OWNERLESS_CALLS.has(callee)))) {
        found = true;
        return;
      }
    }
    const runsNow = running && !ts.isFunctionLike(node);
    node.forEachChild((child) => visit(child, runsNow));
  };
  setup.body.forEachChild((child) => visit(child, true));
  return found;
};

/**
 * The edits that take out of a setup's return object what nothing needs at run time: the hooks that do nothing, and,
 * once it is compiled, the `template`. A shorthand property is a variable, which may be read elsewhere: it stays.
 */
export const deadProperties = (object: ts.ObjectLiteralExpression, isCompiled: boolean): SourceEdit[] =>
  object.properties
    .filter(
      (property) =>
        isEmptyHook(property) ||
        (isCompiled && ts.isPropertyAssignment(property) && propertyName(property) === 'template'),
    )
    .map((property) => {
      // With the line it starts and the comma after it
      const { text } = property.getSourceFile();
      const start = property.getStart();
      const space = /(?:\r?\n)?[\t ]*$/.exec(text.slice(0, start))![0];
      const comma = /^\s*,/.exec(text.slice(property.end));
      return { start: start - space.length, end: property.end + (comma?.[0].length ?? 0), replacement: '' };
    });

/** What the return object of a setup asks of the runtime: its styles, and the hooks that do something */
export const featuresOf = (object: ts.ObjectLiteralExpression | undefined) => {
  const properties = object?.properties ?? [];
  return {
    hasStyles: properties.some((property) => propertyName(property) === 'styles'),
    hasHooks: properties.some((property) => HOOKS.has(propertyName(property)) && !isEmptyHook(property)),
  };
};

/**
 * The props of a component typed Fragment, read from its props type as written in the file: `defineComponent<{
 * title: string; body: Fragment }>`, or an interface or type alias of the file it names. A prop typed Fragment
 * or `Fragment | undefined` is a slot.
 */
export const slotPropsOf = (call: ts.CallExpression): Set<string> => {
  const slots = new Set<string>();
  const isFragment = (type: ts.TypeNode | undefined): boolean =>
    !!type &&
    ((ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && type.typeName.text === 'Fragment') ||
      (ts.isUnionTypeNode(type) && type.types.some(isFragment)) ||
      (ts.isParenthesizedTypeNode(type) && isFragment(type.type)));
  const read = (members: readonly ts.TypeElement[]): void => {
    for (const member of members) {
      if (ts.isPropertySignatureDeclaration(member) && ts.isIdentifier(member.name) && isFragment(member.type))
        slots.add(member.name.text);
    }
  };
  const seen = new Set<string>();
  const visit = (type: ts.TypeNode): void => {
    if (ts.isTypeLiteralNode(type)) read(type.members);
    else if (ts.isIntersectionTypeNode(type)) type.types.forEach(visit);
    else if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && !seen.has(type.typeName.text)) {
      const { text } = type.typeName;
      seen.add(text);
      for (const statement of call.getSourceFile().statements) {
        if (ts.isTypeAliasDeclaration(statement) && statement.name.text === text) visit(statement.type);
        if (ts.isInterfaceDeclaration(statement) && statement.name.text === text) read(statement.members);
      }
    }
  };
  call.typeArguments?.slice(0, 1).forEach(visit);
  return slots;
};
