/**
 * THANE434 — no-change-in-place
 *
 * A signal tells its readers when it is written with another value. A change inside the array or the object it holds
 * is no other value: the page, and every computed that read it, stay as they were.
 *
 *   rows().sort(byName);                                    // ❌ nothing is told
 *   const next = items(); next.push(item); items(next);     // ❌ the same array: no write at all
 *   todos().find((t) => t.id === id)!.done = true;          // ❌ and its row is not made again
 *
 *   rows([...rows()].sort(byName));                         // ✅
 *   items([...items(), item]);                              // ✅
 *   todos(todos().map((t) => (t.id === id ? { ...t, done: true } : t)));   // ✅
 *
 * Reported for a method that changes what it is called on, an assignment to a member, `++` and `delete`, on what a
 * signal or a computed holds: read there (`rows()`), through a `const`, as an item found in it, in a copy of it
 * (`[...rows()]` is a new array of the same items), or given to a callback, a loop, a row of `repeat()` or a function
 * of the file (`@click=${toggle(todo)}`).
 *
 * Not reported: a change of a copy itself (`[...rows()].sort()`); of an object with methods, an instance of a class or
 * an element of the page, which are not plain data; of an array that is written as a copy afterwards
 * (`next.push(item); items([...next])`); and anything in a file the build's type check has not read.
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { FN } from '../../../utils/constants.js';
import { UNTYPED, isSignalKind, type CalleeKind, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { createReporter, declaredFunction, declarationKeyword } from './lint-utils.js';
import { bare, functionAround } from './async-utils.js';

/** The methods that change the array, the `Map` or the `Set` they are called on */
const CHANGES = new Set([
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
  'sort',
  'reverse',
  'fill',
  'copyWithin',
  'set',
  'add',
  'delete',
  'clear',
]);
/** Those that give back what they are called on */
const GIVES_ITSELF = new Set(['sort', 'reverse', 'fill', 'copyWithin', 'set', 'add']);
/** The methods that give one of the items */
const GIVES_ITEM = new Set(['find', 'findLast', 'at', 'get']);
/** The methods that give a new array of the same items */
const COPIES = new Set(['slice', 'filter', 'toSorted', 'toReversed', 'concat']);
/** The methods whose callback is given each item first */
const EACH = new Set(['forEach', 'map', 'filter', 'find', 'findLast', 'findIndex', 'some', 'every', 'flatMap']);

/** Where a value is from: a signal, and what of it the value is */
interface Held {
  /** The signal, as the file writes it: `rows`, `cart.items` */
  signal: string;
  kind: CalleeKind;
  /** What the signal holds itself, something inside that, or a copy with the same items in it */
  as: 'value' | 'inside' | 'copy';
}

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.NO_CHANGE_IN_PLACE, 'error');
  if (!types.has(filePath)) return diagnostics;
  const text = (node: ts.Node): string => node.getText(sourceFile);
  const isData = (node: ts.Node): boolean => types.isData(filePath, node.getStart(sourceFile), node.end);

  let calls: Map<string, ts.CallExpression[]> | undefined;
  /** The calls of a name in the file */
  const callsOf = (name: string): ts.CallExpression[] => {
    if (!calls) {
      const found = (calls = new Map<string, ts.CallExpression[]>());
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
          const { text: called } = node.expression;
          found.set(called, [...(found.get(called) ?? []), node]);
        }
        ts.forEachChild(node, visit);
      };
      visit(sourceFile);
    }
    return calls.get(name) ?? [];
  };

  /** One of the items or members of a value that is held, or of a copy of it */
  const inside = (held: Held | undefined): Held | undefined => held && { ...held, as: 'inside' };
  const copyOf = (held: Held | undefined): Held | undefined =>
    held && held.as !== 'copy' ? { ...held, as: 'copy' } : held;

  /** Whether the file gives a copy members of its own, which are then no longer the signal's */
  const isFilled = (name: ts.Identifier, scope: ts.Node): boolean => {
    let filled = false;
    const visit = (node: ts.Node): void => {
      if (filled) return;
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        (ts.isElementAccessExpression(node.left) || ts.isPropertyAccessExpression(node.left)) &&
        ts.isIdentifier(node.left.expression) &&
        node.left.expression.text === name.text
      ) {
        filled = true;
      }
      ts.forEachChild(node, visit);
    };
    visit(scope);
    return filled;
  };

  /** What a parameter of a function is given, where the call that gives it is written in the file */
  const given = (parameter: ts.ParameterDeclaration, seen: Set<ts.Node>): Held | undefined => {
    const fn = parameter.parent;
    if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn) && !ts.isFunctionDeclaration(fn)) return undefined;
    const index = fn.parameters.indexOf(parameter);
    const call = fn.parent;
    if (ts.isCallExpression(call) && call.arguments.includes(fn as ts.Expression)) {
      if (index !== 0) return undefined;
      const { expression: callee } = call;
      if (ts.isPropertyAccessExpression(callee)) {
        return EACH.has(callee.name.text) && isData(callee.expression)
          ? inside(heldBy(callee.expression, seen))
          : undefined;
      }
      const from = call.arguments[0];
      if (!ts.isIdentifier(callee) || !from || from === (fn as ts.Expression)) return undefined;
      if (callee.text === FN.REPEAT) return inside(heldBy(from, seen));
      return callee.text === FN.WHEN ? (heldBy(from, seen) ?? signalItself(from)) : undefined;
    }
    const name = ts.isFunctionDeclaration(fn)
      ? fn.name
      : ts.isVariableDeclaration(call) && ts.isIdentifier(call.name)
        ? call.name
        : undefined;
    for (const one of name ? callsOf(name.text) : []) {
      const argument = one.arguments[index];
      if (!argument || declaredFunction(one.expression as ts.Identifier) !== fn) continue;
      const held = heldBy(argument, seen);
      if (held && held.as !== 'copy') return held;
    }
    return undefined;
  };

  /** A signal that is given itself, as an async computed is to `when(user, (u) => …)` */
  const signalItself = (node: ts.Expression): Held | undefined => {
    const kind = types.kindAt(filePath, node.getStart(sourceFile), node.end);
    return isSignalKind(kind) ? { signal: text(node), kind, as: 'value' } : undefined;
  };

  /** What a name holds, by its declaration in the scopes around it */
  const heldByName = (id: ts.Identifier, seen: Set<ts.Node>): Held | undefined => {
    const takes = (binding: ts.BindingName): boolean =>
      ts.isIdentifier(binding)
        ? binding.text === id.text
        : binding.elements.some((element) => !ts.isOmittedExpression(element) && takes(element.name));
    const once = (declaration: ts.Node, held: () => Held | undefined): Held | undefined => {
      if (seen.has(declaration)) return undefined;
      seen.add(declaration);
      return held();
    };
    /** Taken whole, or out of it by a pattern */
    const by = (binding: ts.BindingName, held: Held | undefined): Held | undefined =>
      ts.isIdentifier(binding) ? held : inside(held);
    for (let node: ts.Node = id.parent; node; node = node.parent) {
      if (ts.isFunctionLike(node)) {
        const parameter = node.parameters.find((one) => takes(one.name));
        if (parameter) return once(parameter, () => by(parameter.name, given(parameter, seen)));
      }
      if (ts.isForOfStatement(node) && ts.isVariableDeclarationList(node.initializer)) {
        const [one] = node.initializer.declarations;
        const { expression } = node;
        if (one && takes(one.name)) return once(one, () => inside(heldBy(expression, seen)));
      }
      if (!ts.isBlock(node) && !ts.isSourceFile(node)) continue;
      for (const statement of node.statements) {
        if (ts.isFunctionDeclaration(statement) && statement.name?.text === id.text) return undefined;
        if (!ts.isVariableStatement(statement)) continue;
        const declaration = statement.declarationList.declarations.find((one) => takes(one.name));
        if (!declaration) continue;
        const { name, initializer } = declaration;
        if (!initializer || declarationKeyword(statement.declarationList) !== 'const') return undefined;
        return once(declaration, () => {
          const held = heldBy(initializer, seen);
          return held?.as === 'copy' && ts.isIdentifier(name) && isFilled(name, node) ? undefined : by(name, held);
        });
      }
    }
    return undefined;
  };

  /** Where the value of an expression is from, when a signal holds it, or what it was copied from */
  const heldBy = (expression: ts.Expression, seen = new Set<ts.Node>()): Held | undefined => {
    const node = bare(expression);
    if (ts.isIdentifier(node)) return heldByName(node, seen);
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const held = heldBy(node.expression, seen);
      return held && isData(node.expression) ? inside(held) : undefined;
    }
    if (ts.isArrayLiteralExpression(node)) {
      const spread = node.elements.find(ts.isSpreadElement);
      return spread && copyOf(heldBy(spread.expression, seen));
    }
    if (ts.isObjectLiteralExpression(node)) {
      const spread = node.properties.find(ts.isSpreadAssignment);
      return spread && copyOf(heldBy(spread.expression, seen));
    }
    if (ts.isNewExpression(node)) {
      const from = node.arguments?.[0];
      return ts.isIdentifier(node.expression) && /^(?:Map|Set|Array)$/.test(node.expression.text) && from
        ? copyOf(heldBy(from, seen))
        : undefined;
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
      return heldBy(node.left, seen);
    }
    if (!ts.isCallExpression(node)) return undefined;
    if (node.arguments.length === 0) {
      const kind = types.kindAt(filePath, node.expression.getStart(sourceFile), node.expression.end);
      if (isSignalKind(kind)) return { signal: text(node.expression), kind, as: 'value' };
    }
    if (!ts.isPropertyAccessExpression(node.expression)) return undefined;
    const { expression: receiver, name } = node.expression;
    if (name.text === 'from' && text(receiver) === 'Array' && node.arguments[0]) {
      return node.arguments.length === 1 ? copyOf(heldBy(node.arguments[0], seen)) : undefined;
    }
    const wanted = GIVES_ITSELF.has(name.text) || GIVES_ITEM.has(name.text) || COPIES.has(name.text);
    const held = wanted && isData(receiver) ? heldBy(receiver, seen) : undefined;
    return GIVES_ITSELF.has(name.text) ? held : GIVES_ITEM.has(name.text) ? inside(held) : copyOf(held);
  };

  /** Whether the function a change is in then writes the signal with a copy of what it changed */
  const writtenAsCopy = (change: ts.Node, { signal }: Held): boolean => {
    const scope = functionAround(change) ?? sourceFile;
    let written = false;
    const visit = (node: ts.Node): void => {
      if (written) return;
      if (ts.isCallExpression(node) && node.arguments.length === 1 && text(node.expression) === signal) {
        const copied = heldBy(node.arguments[0]!);
        if (copied?.as === 'copy' && copied.signal === signal) written = true;
      }
      ts.forEachChild(node, visit);
    };
    visit(scope);
    return written;
  };

  /** What to write instead of a change of what the signal holds itself: a call of a method, or an assignment */
  const fixOf = (
    held: Held,
    receiver: ts.Expression,
    method: ts.CallExpression | undefined,
    member?: string,
  ): string => {
    const signal = snippet(held.signal, 24);
    const name = method && ts.isPropertyAccessExpression(method.expression) ? method.expression.name.text : '';
    const args = method ? snippet(method.arguments.map(text).join(', '), 32) : '';
    if (/^(?:sort|reverse|fill|copyWithin)$/.test(name)) {
      return `Change a copy: \`[...${snippet(text(receiver), 40)}].${name}(${args})\`.`;
    }
    if (held.kind !== 'signal') {
      return `Make a new value with the change in it where \`${signal}\` gets its value from, which writes a signal.`;
    }
    if (held.as === 'inside') {
      return ts.isPropertyAccessExpression(bare(receiver)) || !member
        ? `Write \`${signal}\` with a new value that has a new object, or a new array, at each level down to the change.`
        : `Write a new object into a new array: \`${signal}(${signal}().map((x) => (x === … ? { ...x, ${snippet(member, 16)}: … } : x)))\`.`;
    }
    if (name === 'push') return `Write a new array: \`${signal}([...${signal}(), ${args}])\`.`;
    if (name === 'unshift') return `Write a new array: \`${signal}([${args}, ...${signal}()])\`.`;
    if (name === 'pop') return `Write a new array: \`${signal}(${signal}().slice(0, -1))\`.`;
    if (name === 'shift') return `Write a new array: \`${signal}(${signal}().slice(1))\`.`;
    if (name === 'splice')
      return `Write a new array: \`${signal}(${signal}().filter((x) => …))\`, or \`.toSpliced(${args})\`.`;
    if (name)
      return `Change a copy, and write that: \`const next = new Map(${signal}())\` (or \`new Set\`), then \`${signal}(next)\`.`;
    return `Write a new object: \`${signal}({ ...${signal}(), ${snippet(member ?? '[key]', 24)}: … })\`, or a copy of the array with the change.`;
  };

  /** Reports a change of `receiver`, written as `change`, when a signal holds it */
  const checkChange = (
    change: ts.Node,
    receiver: ts.Expression,
    method: ts.CallExpression | undefined,
    member?: string,
  ): void => {
    if (!isData(receiver)) return;
    const held = heldBy(receiver);
    if (!held || held.as === 'copy') return;
    if (held.as === 'value' && writtenAsCopy(change, held)) return;
    report(
      change,
      `\`${snippet(text(change), 40)}\` changes in place ${held.as === 'inside' ? 'something in ' : ''}what \`${snippet(held.signal, 24)}\` holds: it is the same value still, so nothing updates.`,
      fixOf(held, receiver, method, member),
    );
  };

  const isMember = (node: ts.Expression): node is ts.PropertyAccessExpression | ts.ElementAccessExpression =>
    ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { expression: receiver, name } = node.expression;
      if (CHANGES.has(name.text)) checkChange(node, receiver, node);
    }
    const target =
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
        ? node.left
        : ts.isDeleteExpression(node)
          ? node.expression
          : (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
              (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)
            ? node.operand
            : undefined;
    const written = target && bare(target);
    if (written && isMember(written)) {
      const member = ts.isPropertyAccessExpression(written)
        ? written.name.text
        : `[${text(written.argumentExpression)}]`;
      checkChange(node, written.expression, undefined, member);
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return diagnostics;
};

export const noChangeInPlace: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_CHANGE_IN_PLACE,
    name: 'no-change-in-place',
    severity: 'error',
    description: 'A signal is written with a new value: what it holds is not changed in place.',
  },
  check,
};
