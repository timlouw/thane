/**
 * Optimistic values: `user.optimistic(next)` in the function of an action becomes a call of what that call of the
 * action gives its function.
 *
 *   const rename = action(async (name: string) => {
 *     user.optimistic((u) => ({ ...u, name }));
 *     await api.rename(name);
 *   });
 *
 * becomes
 *
 *   const rename = action(async (name: string) => { const _o = __opt();
 *     _o(user, (u) => ({ ...u, name }));
 *     await api.rename(name);
 *   });
 *
 * `__opt()` is the optimistic values of the call that is starting (runtime/action.ts). The function takes it
 * before anything else of it runs, so each value is known for the call that gave it, after any `await` and in any
 * function written inside: that call takes its values away when it throws, and reloads the computed when it
 * returns. An async computed has no `optimistic` at run time; the member is there for the types.
 *
 * So an `optimistic()` that is written anywhere else has no call to belong to, and is a build error (THANE425):
 * outside an action, or in a function an action is given by name.
 *
 * An async computed is known by its type, from the build's type check, or by its declaration in the file,
 * `const user = computed(async …)`. In an action's function, the `optimistic()` of what neither says anything
 * about is taken for one too.
 */
import * as ts from 'typescript/ast';
import {
  FRAMEWORK_FN,
  INTERNAL_RUNTIME_SPECIFIER,
  OPTIMISTIC_MEMBER,
  RUNTIME_HELPER,
} from '../../../contracts/index.js';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import { isAsyncComputedCall } from '../../utils/ast-utils.js';
import { UNTYPED, type CalleeKinds } from '../../utils/callee-kinds.js';
import type { SourceEdit } from '../../utils/source-editor.js';
import { importsFromThane } from './async-computed.js';

/** A source that may hold an `optimistic(…)` call: asked before the file is parsed */
export const MAY_HOLD_OPTIMISTIC = new RegExp(`\\.\\s*${OPTIMISTIC_MEMBER}\\s*(?:\\?\\.\\s*)?\\(`);

type FunctionWritten = ts.ArrowFunction | ts.FunctionExpression;

/** Through the parentheses around what a call is given */
const bare = (node: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
};

/** A name for a call's optimistic values that the file does not write: `_o`, or `_o1`, `_o2`… */
const valuesName = (text: string): string => {
  for (let count = 0; ; count++) {
    const name = count === 0 ? '_o' : `_o${count}`;
    if (!new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(text)) return name;
  }
};

/** The names the file declares as an async computed, `const user = computed(async …)`, wherever in it */
const declaredAsync = (sourceFile: ts.SourceFile): Set<string> => {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isAsyncComputedCall(node.initializer)) {
      names.add(node.name.text);
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return names;
};

/**
 * The edits that make each `optimistic()` of an action's function a call of the action call's own, positioned on
 * the file's parse; none for a file without one. `types` is the build's type check, which knows an async computed
 * that the file does not declare. Throws THANE425 for the `optimistic()` of an async computed that is not written
 * in the function of an action.
 *
 * The edits of a function whose body is an expression start where its first `optimistic()` may: the body's is
 * listed after the call's, which is the order `applyEdits` needs to put it in front.
 */
export const optimisticEdits = (
  sourceFile: ts.SourceFile,
  filePath: string,
  types: CalleeKinds = UNTYPED,
): SourceEdit[] => {
  const edits: SourceEdit[] = [];
  const values = valuesName(sourceFile.text);
  const start = (node: ts.Node): number => node.getStart(sourceFile);
  const insert = (at: number, replacement: string): void => void edits.push({ start: at, end: at, replacement });
  const actions = importsFromThane(sourceFile, FRAMEWORK_FN.ACTION);
  let declared: Set<string> | undefined;

  /** Whether what `optimistic()` is called on is an async computed; undefined where neither its type nor the file says */
  const isAsyncComputed = (callee: ts.PropertyAccessExpression): boolean | undefined => {
    const receiver = callee.expression;
    const kind = types.kindAt(filePath, start(receiver), receiver.end);
    if (kind !== 'unknown') return kind === 'async-computed';
    // A value that is not called has an `optimistic` of its own, where the type check knows that for a function
    if (types.kindAt(filePath, start(callee), callee.end) !== 'unknown') return false;
    const name = bare(receiver);
    return (ts.isIdentifier(name) && (declared ??= declaredAsync(sourceFile)).has(name.text)) || undefined;
  };

  /** The function of an action that `node` is written in: the nearest one, through the functions inside it */
  const actionAround = (node: ts.Node): FunctionWritten | undefined => {
    for (let inner: ts.Node = node, outer = node.parent; outer; inner = outer, outer = outer.parent) {
      if (!ts.isArrowFunction(inner) && !ts.isFunctionExpression(inner)) continue;
      let given: ts.Node = inner;
      while (ts.isParenthesizedExpression(given.parent)) given = given.parent;
      const call = given.parent;
      if (
        actions &&
        ts.isCallExpression(call) &&
        call.arguments[0] === given &&
        ts.isIdentifier(call.expression) &&
        call.expression.text === FRAMEWORK_FN.ACTION
      ) {
        return inner;
      }
    }
    return undefined;
  };

  // The functions that take their call's optimistic values, in the order their first `optimistic()` is met
  const takers = new Set<FunctionWritten>();

  const visit = (node: ts.Node): void => {
    node.forEachChild(visit);
    if (
      !ts.isCallExpression(node) ||
      !ts.isPropertyAccessExpression(node.expression) ||
      node.expression.name.text !== OPTIMISTIC_MEMBER
    ) {
      return;
    }
    const receiver = node.expression.expression;
    const computed = isAsyncComputed(node.expression);
    if (computed === false) return;
    const fn = actionAround(node);
    if (!fn) {
      if (!computed) return;
      const written = snippet(`${receiver.getText(sourceFile)}.${OPTIMISTIC_MEMBER}()`, 45);
      throw new TemplateError(
        ErrorCode.OPTIMISTIC_OUTSIDE_ACTION,
        `\`${written}\` is not written in the function of an action, and an optimistic value belongs to the action that saves it.`,
        `Call it in the function given to \`action()\`: \`const save = action(async () => { ${snippet(receiver.getText(sourceFile), 30)}.${OPTIMISTIC_MEMBER}(…); await … });\`.`,
      )
        .at(start(node.expression.name))
        .locatedIn(filePath, sourceFile);
    }
    takers.add(fn);
    // `user.optimistic(next)` → `_o(user, next)`
    insert(start(receiver), `${values}(`);
    edits.push({ start: receiver.end, end: node.arguments.pos, replacement: node.arguments.length > 0 ? ', ' : '' });
  };
  visit(sourceFile);

  for (const fn of takers) {
    const take = `const ${values} = ${RUNTIME_HELPER.OPTIMISTIC}();`;
    if (ts.isBlock(fn.body)) insert(start(fn.body) + 1, ` ${take}`);
    else {
      insert(start(fn.body), `{ ${take} return `);
      insert(fn.body.end, '; }');
    }
  }
  if (edits.length > 0) {
    // An import where the file ends is hoisted as any other is, and no edit of another transform starts there
    insert(sourceFile.text.length, `\nimport { ${RUNTIME_HELPER.OPTIMISTIC} } from '${INTERNAL_RUNTIME_SPECIFIER}';\n`);
  }
  return edits;
};
