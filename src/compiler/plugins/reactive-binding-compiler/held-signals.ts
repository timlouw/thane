/**
 * The signals a component's setup declares that still hold their declared value when its bindings start.
 *
 * A template holds a signal's literal first value as its static text (`<p>0</p>` for `signal(0)`), so a binding
 * that writes the value again as it starts writes what is already there. The write is needed only when the
 * signal may have changed since it was declared, and what runs between the two is the setup's own statements
 * and whatever they call: the bindings subscribe before any code of the template runs (see emitBindings), and
 * `onMount` runs after them.
 *
 * So a signal holds its value when nothing that runs in the setup can write it. That is read from the setup's
 * text alone, and anything it cannot tell keeps the write:
 *
 * - The signal is a `const` among the setup's own statements, and its name is declared once in the setup.
 * - Every use of its name is a read (`count()`), or is written where nothing runs before the bindings do:
 *   in the component's template, in a function of the returned object (`onMount: () => …`), or in a function
 *   of the setup (a `const` or a declaration among its statements, its name declared once) that is itself
 *   named only in such places.
 *
 * A write in the setup or in an effect, the signal passed to a call, kept under another name or given a
 * subscriber, and a handler that is also called or handed on in the setup, are each a use that is neither.
 */
import * as ts from 'typescript/ast';
import { isSignalCall } from '../../utils/index.js';
import { unwrapParens } from '../../utils/component-ast.js';
import { propertyName, shorthandName } from '../../utils/ast-utils.js';

/** The returned object's keys whose value the runtime calls, after the bindings: a function's name is deferred there */
const CALLED_AFTER_BIND = new Set(['onMount', 'onDestroy']);

/** How many times each name is declared in `root`: by a variable, a parameter, a function, a class or an enum */
const declarationCounts = (root: ts.Node): Map<string, number> => {
  const counts = new Map<string, number>();
  const visit = (node: ts.Node): void => {
    if (
      (ts.isVariableDeclaration(node) ||
        ts.isParameterDeclaration(node) ||
        ts.isBindingElement(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isClassDeclaration(node) ||
        ts.isClassExpression(node) ||
        ts.isEnumDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name)
    ) {
      counts.set(node.name.text, (counts.get(node.name.text) ?? 0) + 1);
    }
    node.forEachChild(visit);
  };
  visit(root);
  return counts;
};

/** Whether an identifier is a name and not a use of one: a declaration's, a member's (`a.name`), or a key's */
const isNameOnly = (node: ts.Identifier): boolean => {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.name === node;
  if (ts.isBindingElement(parent)) return parent.propertyName === node || parent.name === node;
  return (
    (ts.isVariableDeclaration(parent) ||
      ts.isParameterDeclaration(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent) ||
      ts.isEnumDeclaration(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isMethodDeclaration(parent)) &&
    parent.name === node
  );
};

const isFunction = (node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression =>
  ts.isArrowFunction(node) || ts.isFunctionExpression(node);

/**
 * The names of the signals of `setup` that hold their declared value when the bindings of `template`, the
 * component's own, start. `returned` is the object the setup returns, when it returns one.
 */
export const signalsHeldAtBind = (
  setup: ts.ArrowFunction | ts.FunctionExpression,
  template: ts.Node,
  returned: ts.ObjectLiteralExpression | undefined,
): Set<string> => {
  const held = new Set<string>();
  if (!ts.isBlock(setup.body)) return held;
  const counts = declarationCounts(setup);
  const once = (name: string): boolean => counts.get(name) === 1;

  // The setup's own signals, and its own functions by name
  const signals = new Set<string>();
  const functions = new Map<string, ts.Node>();
  for (const statement of setup.body.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name && once(statement.name.text)) {
      functions.set(statement.name.text, statement);
    }
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!ts.isIdentifier(name) || !initializer || !once(name.text)) continue;
      if (isFunction(initializer)) functions.set(name.text, initializer);
      else if (ts.isCallExpression(initializer) && isSignalCall(initializer)) signals.add(name.text);
    }
  }
  if (signals.size === 0) return held;

  // Every use of those names
  const uses = new Map<string, ts.Identifier[]>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && (signals.has(node.text) || functions.has(node.text)) && !isNameOnly(node)) {
      uses.set(node.text, [...(uses.get(node.text) ?? []), node]);
    }
    node.forEachChild(visit);
  };
  visit(setup);

  // Where nothing runs before the bindings do: the template, and the returned object's functions
  const after: ts.Node[] = [template];
  for (const property of returned?.properties ?? []) {
    if (ts.isMethodDeclaration(property)) after.push(property);
    else if (ts.isShorthandPropertyAssignment(property)) {
      if (CALLED_AFTER_BIND.has(shorthandName(property).text)) after.push(property.name);
    } else if (ts.isPropertyAssignment(property)) {
      const value = unwrapParens(property.initializer);
      const key = propertyName(property) ?? '';
      if (isFunction(value) || (ts.isIdentifier(value) && CALLED_AFTER_BIND.has(key))) after.push(value);
    }
  }
  const within = (use: ts.Node, places: Iterable<ts.Node>): boolean => {
    for (const place of places) if (use.pos >= place.pos && use.end <= place.end) return true;
    return false;
  };

  // The setup's functions that are named only there, or in one another: none of them is called before
  const deferred = new Map(functions);
  for (let changed = true; changed;) {
    changed = false;
    for (const name of [...deferred.keys()]) {
      if ((uses.get(name) ?? []).every((use) => within(use, after) || within(use, deferred.values()))) continue;
      deferred.delete(name);
      changed = true;
    }
  }

  const isRead = (use: ts.Identifier): boolean =>
    ts.isCallExpression(use.parent) && use.parent.expression === use && use.parent.arguments.length === 0;
  for (const name of signals) {
    if ((uses.get(name) ?? []).every((use) => isRead(use) || within(use, after) || within(use, deferred.values()))) {
      held.add(name);
    }
  }
  return held;
};
